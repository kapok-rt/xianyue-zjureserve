// 两个业务均由学校 CAS 发起，随后仅向各自的正式站点发请求。
const classroom = 'https://jxzygl.zju.edu.cn'
const arts = 'https://myarts.zju.edu.cn'
const app = 'APP_60DF05B95A5C448391B1'
const workbench = arts + '/view/' + app + '/workbench/mobile-booking'
const artsCallback = arts + '/service/api/sso/cas/callback'
const proxy = 'https://itservice.zju.edu.cn/zju-lowcode-api/auth/cas-proxy'

async function piano(account, network, sdk) {
  const target = artsCallback + '?tenantId=default&redirectUri=' + encodeURIComponent(workbench)
  // 先走琴房的正式入口，避免微信尚未允许回调域名时反复签发统一认证票据。
  const entry = await network.fetch(proxy + '/login?service=' + encodeURIComponent(target), { redirect: 'manual' })
  const location = entry.headers.get('location') || ''
  if (entry.status !== 302 || !location.startsWith('https://zjuam.zju.edu.cn/cas/login?')) throw new Error()
  const param = /[?&]service=([^&#]+)/.exec(location)
  if (!param) throw new Error()
  const service = decodeURIComponent(param[1])
  if (service !== proxy + '/callback?targetService=' + encodeURIComponent(target)) throw new Error()
  const callback = await account.loginSvc(service)
  if (!callback.startsWith(proxy + '/callback?')) throw new Error()
  const forward = await network.fetch(callback)
  const url = forward.headers.get('location')
  if (!url || !url.startsWith(artsCallback + '?')) throw new Error()
  const jar = sdk.createCookieJar()
  const response = await sdk.fetchWithCookie(url, { redirect: 'manual' }, jar)
  const destination = response.headers.get('location') || ''
  if (!destination.startsWith(workbench + '?') || !/[?&]sso_login=success(?:&|$)/.test(destination)) throw new Error()
  return {
    async fetch(path, options) {
      const r = await sdk.fetchWithCookie(arts + '/service/' + app + '/v1/' + path, options, jar)
      return json(r, 200)
    }
  }
}

async function borrow(account, network) {
  const service = classroom + '/zypt/loading?redirect=/index'
  const callback = await account.loginSvc(service)
  if (!callback.startsWith(classroom + '/zypt/loading?')) throw new Error()
  const match = /[?&]ticket=([^&#]+)/.exec(callback)
  if (!match) throw new Error()
  const response = await network.fetch(classroom + '/service-auth/api/authentication/cas/authenticationToken', {
    method: 'POST', headers: { 'Content-Type': 'application/json;charset=UTF-8' },
    body: JSON.stringify({ code: decodeURIComponent(match[1]), service })
  })
  const { data } = await json(response, 0)
  if (typeof data !== 'string' || !/^\S+$/.test(data)) throw new Error()
  return {
    async fetch(path, body) {
      const r = await network.fetch(classroom + '/service-zypt/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'Access-Token': data, 'Content-Type': 'application/json;charset=UTF-8' },
        body: body ? JSON.stringify(body) : undefined
      })
      return (await json(r, 0)).data
    }
  }
}

async function json(response, success) {
  const body = response.status === 200 ? await response.json().catch(() => null) : null
  if ([401, 403].includes(response.status) || (body && [401, 403, 2].includes(Number(body.code)))) {
    const error = new Error('平台未接受本次登录，请在校方入口核对权限。')
    error.code = 'AUTH'
    throw error
  }
  if (!body || String(body.code) !== String(success)) throw new Error('平台未返回有效结果。')
  return body
}

async function connect(platform, account, network, sdk, params, cancelled) {
  const isPiano = platform === 'piano'
  let client
  try {
    client = isPiano ? await piano(account, network, sdk) : await borrow(account, network)
  } catch (err) {
    if (err.code === 'AUTH') throw err
    throw network.failure()
  }
  if (cancelled()) return
  const provider = isPiano ? require('../providers/piano-availability') : require('../providers/borrow')
  const result = await provider.query(params, client)
  return { result, access: { client } }
}

module.exports = { connect, app }
