// 开发工具进程：认证和原始业务数据留在 Node，不开放 HTTP 服务。
const path = require('node:path')
const { createRequire } = require('node:module')
const execFile = require('node:util').promisify(require('node:child_process').execFile)
const session = require('../utils/session')
const login = require('../utils/login')
const services = new Map([
  ['bus', { name: '班车', view: 'booking', provider: require('../providers/bus-availability') }],
  ['seminar', { name: '研讨间', view: 'seminar', platform: 'library', provider: require('../providers/seminar') }],
  ['piano', { name: '琴房', view: 'availability', provider: require('../providers/piano-availability') }],
  ['classroom', { name: '教室借用', view: 'terms', provider: require('../providers/borrow') }],
  ['library', { name: '图书馆', view: 'availability', provider: require('../providers/seat-availability') }]
])
const [port, authRoot, sdkPath, venuePath] = process.argv.slice(2)
if (process.platform === 'win32') services.set('kitchen', { name: '毕至居' })
if (venuePath) {
  const venue = require('./venue.cjs')
  const client = venue.loadClient(venuePath)
  services.set('sports', {
    name: '体育场馆', view: 'availability',
    connect: account => venue.connect(client, account, step => { stage = step })
  })
}
const automator = require(path.resolve(sdkPath))
const authRequire = createRequire(path.resolve(authRoot, 'package.json'))
const dotenv = authRequire('dotenv')

let stage = '连接开发者工具'
let stopped = false
let authError = ''
let active
let nextChoice = 0
for (const service of services.values()) service.choices = new Map()

// 使用与真机相同的登录、业务查询与地址白名单，只替换底层 wx.request。
// 不向控制台或模拟器转发原始异常、请求头、URL 参数或响应正文。
async function request({ url, method, header, data, dataType, timeout }) {
  const endpoint = new URL(url)
  if (!['https://zjuam.zju.edu.cn', 'https://car.zju.edu.cn', 'https://booking.lib.zju.edu.cn',
    'https://itservice.zju.edu.cn', 'https://myarts.zju.edu.cn', 'https://jxzygl.zju.edu.cn'].includes(endpoint.origin)) throw Error()
  stage = endpoint.pathname
  let body = data
  if (data && typeof data === 'object') {
    // wx.request 的默认请求体为 JSON，班车部分接口显式要求表单。
    header ||= { 'content-type': 'application/json' }
    body = header['content-type'] === 'application/x-www-form-urlencoded' ? new URLSearchParams(data) : JSON.stringify(data)
  }
  const res = await fetch(url, { method, headers: header, body, redirect: 'manual', signal: AbortSignal.timeout(timeout) })
  stage += ' HTTP ' + res.status
  if (res.status === 401 || res.status === 403) active.error = active.name + '授权失效或权限不足。'
  if (endpoint.hostname === 'zjuam.zju.edu.cn' && method === 'POST' && res.status !== 302) {
    authError = '统一认证未通过，已停止自动登录。'
  }
  const text = await res.text()
  return {
    statusCode: res.status, header: Object.fromEntries(res.headers), cookies: res.headers.getSetCookie(),
    data: dataType === 'text' ? text : JSON.parse(text)
  }
}

global.wx = {
  request(options) {
    request(options).then(options.success, err => {
      const code = String(err.cause?.code || '')
      if (/CERT|TLS|SSL|UNABLE_TO_VERIFY/.test(code)) active.error = '安全连接失败，请检查证书。'
      options.fail({ errMsg: 'request:fail' })
    })
    // fetch(manual) 已将包括 302 在内的响应一次性交给 success。
    return { onHeadersReceived() {} }
  }
}

async function signIn(platform, params) {
  if (authError) throw Error()
  stage = '本机统一认证配置'
  const env = {}
  const { error } = dotenv.config({ path: path.join(authRoot, '.env'), processEnv: env, quiet: true })
  if (error || !env.ZJU_USERNAME || !env.ZJU_PASSWORD) {
    authError = '本机统一认证配置不可用。'
    throw Error()
  }
  try {
    const account = { student: env.ZJU_USERNAME, password: env.ZJU_PASSWORD }
    let result
    if (active.connect) {
      active.provider = active.connect(account)
      result = await active.provider.query(params)
    } else {
      result = await login.authenticate(platform, account, params, () => stopped)
    }
    if (!result || stopped) throw Error()
    active.authenticated = true
    return result
  } catch {
    active.error ||= active.name + '登录未完成，已停止自动重试。'
    throw Error()
  }
}

async function read(service, choice, refresh, slot) {
  if (active.error || stopped) throw Error()
  if (service === 'kitchen') {
    // 仅打开固定网页。不从模拟器接收命令、链接或身份信息。
    stage = '打开毕至居'
    const url = require('../providers/index').find(item => item.id === 'kitchen').webPage
    await execFile('pwsh', ['-NoProfile', '-NonInteractive', '-Command',
      "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:XIANYUE_KITCHEN"],
      { env: { ...process.env, XIANYUE_KITCHEN: url }, windowsHide: true, timeout: 8000 })
    return { result: true }
  }
  const platform = active.platform || service
  const { choices, view, provider } = active
  let params = choice === 0 ? {} : choices.get(choice)
  if (!params) throw Error()
  if (slot && service === 'classroom' && params.campus && !params.slot) {
    params = { ...params, slot: { day: slot.day, from: slot.from, to: slot.to } }
  }
  // 日期和馆舍为公开目录；只有选定馆舍后才登录图书馆。
  const needsLogin = active.connect ? !active.provider :
    (platform !== 'library' || params.hallId) && !session.signedIn(platform)
  if (needsLogin && active.authenticated) {
    active.error = '本次开发会话已结束，请重新启动调试。'
    throw Error()
  }
  const result = needsLogin ? await signIn(platform, params) :
    service === 'seminar' ? await provider.query(params, { refresh }) : await provider.query(params)
  if (stopped) throw Error()
  if (!choice) choices.clear()
  // 选项与翻页按钮只能引用本平台已返回的参数，不能接收任意请求或业务字段。
  function remember(values) {
    choices.set(++nextChoice, values)
    return { view, choice: nextChoice }
  }
  const rows = result.rows.map(({ title, meta, detail, status, params, tags }) => {
    const row = { title, meta, detail, status }
    if (service === 'sports' && tags) row.tags = { campus: tags.campus, sport: tags.sport }
    // 教室详情使用公开目录的 ID，在小程序内读取，与自习教室入口相同。
    if (service === 'classroom' && params?.view === 'room') row.params = { view: 'room', roomId: params.roomId }
    else if (params) row.params = remember(params)
    return row
  })
  const actions = (result.actions || []).map(({ label, params }) => ({ label, params: remember(params) }))
  const { title, section, empty, note, timeRange } = result
  const filters = service === 'sports' ? result.filters : undefined
  return { result: { title, section, empty, note, timeRange, rows, actions, filters } }
}

// 仅通过官方自动化连接，在本次模拟器中装配查询函数。重新编译即还原。
function attach(withSports, withBrowser) {
  if (wx.getDeviceInfo().platform !== 'devtools' || typeof xianyueRead !== 'function') return false
  const app = getApp()
  if (app.queryDevReply) return false
  const providers = [
    ['bus', require('providers/bus-availability.js')],
    ['piano', require('providers/piano-availability.js')],
    ['classroom', require('providers/borrow.js')],
    ['seminar', require('providers/seminar.js')],
    ['library', require('providers/seat-availability.js')]
  ]
  const pending = new Map()
  let serial = 0
  app.queryDevReply = function (id, reply) {
    const cb = pending.get(id)
    if (cb) cb(reply)
  }
  function query(platform, params, options) {
    return new Promise((resolve, reject) => {
      const id = ++serial
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error('本机调试未响应，请重新启动调试。'))
      }, 45000)
      pending.set(id, reply => {
        clearTimeout(timer)
        pending.delete(id)
        if (reply.error) reject(new Error(reply.error))
        else resolve(reply.result)
      })
      xianyueRead(id, platform, params.choice || 0, !!(options && options.refresh), params.slot || null)
    })
  }
  const restore = providers.map(([platform, provider]) => {
    const original = provider.query
    provider.query = (params, options) => query(platform, params, options)
    return () => { provider.query = original }
  })
  if (withBrowser) app.openKitchen = () => query('kitchen', {})
  if (withSports) {
    const sports = require('providers/index.js').find(item => item.id === 'sports')
    const original = sports.query
    sports.query = async (params, options) => {
      if (params.view === 'availability') return query('sports', params, options)
      const result = await original(params, options)
      return {
        ...result, note: '',
        actions: [{ label: '查场馆空档', params: { view: 'availability' } }]
      }
    }
    restore.push(() => { sports.query = original })
  }
  app.detachQueryDev = function () {
    restore.forEach(reset => reset())
    pending.forEach(cb => cb({ error: '本地调试已结束。' }))
    delete app.queryDevReply
    delete app.openKitchen
    delete app.detachQueryDev
  }
  return true
}

let ide
async function stop() {
  if (stopped) return
  stopped = true
  session.clear()
  for (const service of services.values()) service.choices.clear()
  if (ide) {
    await ide.evaluate(function () { if (getApp().detachQueryDev) getApp().detachQueryDev() }).catch(() => {})
    await ide.disconnect()
  }
  process.exit(0)
}

async function connect() {
  if (ide) {
    const ready = await ide.evaluate(function () { return !!getApp().queryDevReply }).catch(() => false)
    if (ready) return
    await ide.disconnect().catch(() => {})
  }
  ide = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:' + port })
  const current = ide
  let pending = Promise.resolve()
  await ide.exposeFunction('xianyueRead', (id, platform, choice, refresh, slot) => {
    if (!services.has(platform) || !Number.isSafeInteger(id) || !Number.isSafeInteger(choice)) return
    pending = pending.then(async () => {
      active = services.get(platform)
      let reply
      try {
        reply = await read(platform, choice, refresh === true, slot)
      } catch (err) {
        if (err.code === 'AUTH') active.error = active.name + '授权已失效，请重新登录。'
        if (platform === 'sports' && !active.error) {
          if (err.code === 'FORBIDDEN') active.error = '当前身份无权查询该场地。'
          else if (err.code !== 'DATA') active.error = '场馆平台未完成查询，本次调试已暂停场馆请求。'
        }
        const error = authError || active.error || active.name + '数据暂不可用，请返回重新查询。'
        console.log(stage + '：' + error)
        reply = { error }
      }
      if (current !== ide) return
      await current.evaluate(function (id, reply) {
        if (getApp().queryDevReply) getApp().queryDevReply(id, reply)
      }, id, reply)
    }).catch(stop)
  })
  if (!await ide.evaluate(attach, services.has('sports'), services.has('kitchen'))) throw Error()
  console.log('先约只读调试已连接，重新编译后按回车重连，按 Ctrl+C 结束。')
}

async function main() {
  if (!/^\d+$/.test(port)) throw Error()
  // 自动化启动时，首轮编译可能在连接建立后才替换运行时。
  await connect()
  let connecting = false
  async function reconnect() {
    if (connecting || stopped) return
    connecting = true
    try { await connect() }
    catch { console.error('请等待编译结束后按回车重连。') }
    finally { connecting = false }
  }
  setTimeout(reconnect, 5000)
  if (process.stdin.isTTY) process.stdin.on('data', reconnect)
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  setTimeout(stop, 30 * 60 * 1000)
}

main().catch(() => { console.error('无法连接先约模拟器，请检查自动化端口。'); process.exit(1) })
