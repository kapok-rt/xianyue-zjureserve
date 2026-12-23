// 仅实现 login-zju 在统一认证和只读查询中使用的 Fetch 子集。
const campus = 'https://zjuam.zju.edu.cn'
const library = 'https://booking.lib.zju.edu.cn'
const busCallback = 'https://car.zju.edu.cn/pages/index/login'
const busLoginUrl = campus + '/cas/oauth2.0/authorize?response_type=code&client_id=NgRUUG0GFEOUjsV3Vc&redirect_uri=' + busCallback
const permissions = new Map([
  ['GET ' + campus + '/cas/login', '统一认证页面'],
  ['POST ' + campus + '/cas/login', '统一身份验证'],
  ['GET ' + campus + '/cas/v2/getPubKey', '认证准备'],
  ['GET ' + campus + '/cas/oauth2.0/authorize', '班车授权'],
  ['GET ' + campus + '/cas/oauth2.0/callbackAuthorize', '班车授权回调'],
  ['POST https://car.zju.edu.cn/platform/weChat/zdLoginCode', '班车登录'],
  ['GET https://itservice.zju.edu.cn/zju-lowcode-api/auth/cas-proxy/login', '琴房认证入口'],
  ['GET https://itservice.zju.edu.cn/zju-lowcode-api/auth/cas-proxy/callback', '琴房认证回调'],
  ['GET https://myarts.zju.edu.cn/service/api/sso/cas/callback', '琴房登录'],
  ['GET https://myarts.zju.edu.cn/service/APP_60DF05B95A5C448391B1/v1/form/advancedSearch.json', '琴房目录'],
  ['POST https://myarts.zju.edu.cn/service/APP_60DF05B95A5C448391B1/v1/functions/mobile_booking_query_service/invoke.json', '琴房时段'],
  ['POST https://jxzygl.zju.edu.cn/service-auth/api/authentication/cas/authenticationToken', '教室登录'],
  ['GET https://jxzygl.zju.edu.cn/service-zypt/api/jsjy/jsjyjs/cxKfjyXnList', '可借学年'],
  ['GET https://jxzygl.zju.edu.cn/service-zypt/api/jsjy/jsjyjs/cxKfjyXqList', '可借学期'],
  ['POST https://jxzygl.zju.edu.cn/service-zypt/api/jsjy/jsjyjs/pagingJsxqxx', '可借教室'],
  ['GET ' + library + '/api/cas/cas', '图书馆登录回调'],
  ['POST ' + library + '/api/cas/user', '图书馆会话'],
  ['POST ' + library + '/reserve/index/list', '馆舍区域列表'],
  ['POST ' + library + '/api/Seminar/v1seminar', '研讨间时段'],
  ['POST ' + library + '/api/Seat/date', '座位时段'],
  ['POST ' + library + '/api/Seat/seat', '座位余量']
])

class URL {
  constructor(url) {
    const parts = /^https:\/\/([a-z.]+)(\/[a-zA-Z0-9_/.-]+)(?:\?[^#\s]*)?$/.exec(url)
    if (!parts) throw new Error('不支持的请求地址。')
    this.protocol = 'https:'
    this.hostname = parts[1]
    this.pathname = parts[2]
  }
}

class Headers extends Map {
  set(name, value) {
    return super.set(name.toLowerCase(), value)
  }
  get(name) {
    return super.get(name.toLowerCase())
  }
}

function response(status, header, cookies, data) {
  const headers = new Headers(Object.entries(header || {}))
  if (cookies && cookies.length) {
    headers.delete('set-cookie')
    headers[Symbol.iterator] = function* () {
      yield* headers.entries()
      for (const value of cookies) yield ['set-cookie', value]
    }
  }
  return {
    status, headers,
    async text() { return data },
    async json() { return JSON.parse(data) }
  }
}

function send(url, method, header, data) {
  return new Promise((resolve, reject) => {
    const task = wx.request({
      url, method, header, data, timeout: 12000,
      dataType: 'text', responseType: 'text', redirect: 'manual',
      success(res) {
        resolve(response(res.statusCode, res.header, res.cookies, res.data))
      },
      fail({ errMsg }) {
        const domain = /domain list|not in domain|合法域名/i.test(errMsg)
        const tls = /ssl|certificate|tls/i.test(errMsg)
        const message = domain ? '小程序未配置请求域名 ' + new URL(url).hostname + '。' :
          tls ? '安全连接失败。' : /timeout/i.test(errMsg) ? '请求超时。' : '网络请求未完成。'
        const error = new Error(message)
        error.code = domain ? 'DOMAIN' : tls ? 'TLS' : 'NETWORK'
        reject(error)
      }
    })
    task.onHeadersReceived(res => {
      const location = res.header && (res.header.Location || res.header.location)
      if ((res.statusCode >= 300 && res.statusCode < 400) || (!res.statusCode && location)) {
        resolve(response(res.statusCode || 302, res.header, res.cookies, ''))
      }
    })
  })
}

async function fetch(url, init = {}, state = {}) {
  state.stage = '认证跳转地址'
  state.status = null
  const method = (init.method || 'GET').toUpperCase()
  const parsed = new URL(url)
  const path = 'https://' + parsed.hostname + parsed.pathname
  const stage = permissions.get(method + ' ' + path)
  if (!stage) throw new Error('不支持的操作。')
  if (path.endsWith('/mobile_booking_query_service/invoke.json')) {
    const { input } = JSON.parse(init.body)
    if (!input || input.action !== 'get_availability') throw new Error('仅可查询琴房时段。')
  }
  state.stage = stage
  if (stage === '班车授权' || stage === '班车授权回调' || stage === '统一认证页面') {
    state.steps = (state.steps || 0) + 1
    if (state.steps > 10) throw new Error('认证跳转次数过多。')
  }
  const entries = init.headers instanceof Headers ? init.headers : Object.entries(init.headers || {})
  const header = {}
  for (const [name, value] of entries) {
    // 沿用微信原生的客户端标识；只允许 SDK 的业务请求头。
    if (/^(content-type|authorization|access-token|cookie|accept|lang)$/i.test(name)) header[name] = value
  }
  try {
    const result = await send(url, method, header, init.body)
    state.status = result.status
    return result
  } catch (err) {
    const known = ['DOMAIN', 'TLS', 'NETWORK'].includes(err.code)
    state.networkError = new Error(stage + '：' + (known ? err.message : '网络请求失败，请检查连接。'))
    state.networkError.code = known ? err.code : 'NETWORK'
    throw state.networkError
  }
}

// 只留最近一步的固定名称和状态，不保留地址、响应内容或异常原文。
function transport() {
  const state = { stage: '登录初始化' }
  return {
    URL, Headers, fetch: (url, init) => fetch(url, init, state),
    rejected: () => state.stage === '统一身份验证' && state.status === 200,
    failure() {
      const { stage, status } = state
      if (state.networkError) return state.networkError
      if (stage === '统一身份验证' && status === 200) return new Error('统一认证未通过，请在校方页面核对账号或完成额外验证。')
      if (stage === '图书馆登录回调' && status === 200) return new Error('未收到图书馆登录回调，请检查微信是否支持手动跳转。')
      return new Error(stage + '未完成' + (status ? '（HTTP ' + status + '）' : '') + '。')
    }
  }
}

// 开发者工具的部分版本即使声明支持 manual，也会跟随重定向。
// 只在桌面端，使用统一认证入口自身的匿名跳转判断，不依赖其他站点。
async function checkRuntime() {
  if (typeof BigInt !== 'function' || !wx.canIUse('request.object.redirect')) {
    throw new Error('当前微信版本不支持登录，请更新微信。')
  }
  const platform = wx.getDeviceInfo().platform
  if (!['devtools', 'windows', 'mac'].includes(platform)) return
  const res = await send(busLoginUrl, 'GET', {})
  if (res.status < 300 || res.status >= 400 || !res.headers.get('location')) {
    throw new Error(platform === 'devtools'
      ? '当前模拟器会跳过登录回调。请在开发者工具中选择「预览」，用微信打开先约。'
      : '当前电脑微信没有返回登录需要的跳转信息。请使用手机微信打开先约。')
  }
}

module.exports = { transport, checkRuntime, busCallback, busLoginUrl }
