const session = require('./session')
const { areas } = require('../providers/seat-availability')
const { checkRuntime, transport, busCallback, busLoginUrl } = require('./wx-fetch')

// 沿用已选「记住」的存储键。仅本机的统一认证账号共用，业务会话独立。
const accountKey = 'xianyue.library.remembered'
const maxSessionAge = 30 * 60 * 1000
let needsInput = false

function canRemember() {
  return wx.canIUse('setStorage.object.encrypt') && wx.canIUse('getStorage.object.encrypt')
}

function remembered() {
  return wx.getStorageInfoSync().keys.includes(accountKey)
}

async function forget() {
  needsInput = true
  session.clear()
  if (remembered()) await wx.removeStorage({ key: accountKey })
}

// 只有受限查询需要认证时才恢复，不在启动、浏览公开内容或后台定时登录。
async function restore(platform, params, cancelled) {
  if (needsInput || !remembered()) return
  await checkRuntime()
  if (cancelled()) return
  return authenticate(platform, { saved: true }, params, cancelled)
}

// 密码不传给页面 data、路由、事件或日志。
async function authenticate(platform, input, params, cancelled) {
  if (!['library', 'bus', 'piano', 'classroom'].includes(platform)) throw new Error('不支持的登录入口。')
  if (input.saved) {
    if (!canRemember()) throw new Error('此设备不支持读取加密账号，请清除后重新输入。')
    try {
      const result = await wx.getStorage({ key: accountKey, encrypt: true })
      input = { ...result.data, saved: true }
    } catch {
      needsInput = true
      throw new Error('无法读取本机账号，请清除后重新输入。')
    }
  }
  const student = String(input.student || '').trim()
  if (!student || !input.password) throw new Error('请输入学号和密码。')
  if (cancelled()) return
  const network = transport()
  const sdk = require('../vendor/library')(network)
  const { ZJUAM, BOOKINGLIB } = sdk
  const account = new ZJUAM(student, input.password)
  let login
  try {
    if (platform === 'bus') login = await busLogin(account, network, cancelled)
    else if (platform === 'library') login = await libraryLogin(account, BOOKINGLIB, params, network, cancelled)
    else login = await require('./service-login').connect(platform, account, network, sdk, params, cancelled)
  } catch (err) {
    if (input.saved && network.rejected()) needsInput = true
    throw err
  }
  if (cancelled()) return
  if (input.remember && !input.saved && canRemember()) {
    try {
      await wx.setStorage({ key: accountKey, data: { student, password: input.password }, encrypt: true })
    } catch {
      wx.showToast({ title: '登录成功，未能保存账号', icon: 'none' })
    }
  }
  if (cancelled()) return
  needsInput = false
  session.establish(platform, { ...login.access, expiresAt: Date.now() + maxSessionAge })
  // 在具体区域或车次上续期时，回到原查询，不把用户送回目录。
  if (platform === 'library' && params.areaId) return require('../providers/seat-availability').query(params)
  if (platform === 'bus' && params.originName) return require('../providers/bus-availability').query(params)
  return login.result
}

async function libraryLogin(account, BOOKINGLIB, params, network, cancelled) {
  // 仅在首次 fetch 时登录。完成后解除 SDK 到统一认证对象的引用。
  const client = new BOOKINGLIB({
    loginSvc: service => {
      if (!account || cancelled()) throw new Error('请重新登录。')
      const current = account
      account = null
      return current.loginSvc(service)
    }
  })
  try {
    const result = params.view === 'seminar'
      ? await require('../providers/seminar').schedule(params, client)
      : await areas(params, client)
    return { result, access: { client } }
  } catch (err) {
    if (err && ['QUERY', 'HTTP'].includes(err.code)) throw err
    if (err && err.code === 'AUTH') throw new Error('图书馆未接受本次会话，请在原平台确认登录状态。')
    throw network.failure()
  } finally {
    account = null
  }
}

// 沿用校车网站公开的登录入口和校方回调，授权码仅交回本部班车平台。
async function busLogin(account, network, cancelled) {
  let body
  try {
    await account.login()
    if (cancelled()) return {}
    const callback = await account.loginSvc_oauth2(busLoginUrl)
    if (cancelled()) return {}
    if (!callback.startsWith(busCallback + '?')) throw new Error()
    const match = /[?&]code=([^&#]+)/.exec(callback)
    if (!match) throw new Error()
    const response = await network.fetch('https://car.zju.edu.cn/platform/weChat/zdLoginCode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: 'code=' + encodeURIComponent(decodeURIComponent(match[1]))
    })
    if (response.status !== 200) throw new Error()
    body = await response.json()
  } catch {
    throw network.failure()
  }
  const data = body && body.data
  if (!data || String(body.success) !== '0' || String(data.status) !== '1' ||
      typeof data.tokenType !== 'string' || !/^\S+$/.test(data.tokenType) ||
      typeof data.accessToken !== 'string' || !/^\S+$/.test(data.accessToken)) {
    throw new Error('班车平台未接受本次登录，请在校方入口核对乘车资格。')
  }
  if (cancelled()) return {}
  const authorization = data.tokenType + ' ' + data.accessToken
  const result = await require('../providers/bus-availability').query({}, authorization)
  return { result, access: { authorization } }
}

module.exports = { checkRuntime, canRemember, remembered, forget, authenticate, restore }
