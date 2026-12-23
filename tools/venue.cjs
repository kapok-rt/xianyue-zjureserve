// 只在本地调试进程加载用户指定的场馆客户端；不将外部 SDK 或会话打进小程序。
const { registerHooks } = require('node:module')
const { pathToFileURL } = require('node:url')
const { resolve } = require('node:path')

const service = 'http://tyys.zju.edu.cn/venue-server/sso/manageLogin'
const origin = 'http://www.tyys.zju.edu.cn'
const api = '/venue-server'
const catalog = '/api/reservation/campus/venue/info'
const day = '/api/reservation/day/info'
const availability = require('../providers/sports-availability')
const { transport } = require('../utils/wx-fetch')
const createLibrary = require('../vendor/library')

function loadClient(file) {
  const entry = pathToFileURL(resolve(file)).href
  const host = pathToFileURL(require.resolve('./venue-host.mjs')).href
  // 仅替换场馆模块的 CLI 宿主接口，保留客户端本身的请求、登录和角色检查。
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL === entry && specifier.startsWith('.')) return { url: host, shortCircuit: true }
      return next(specifier, context)
    }
  })
  try {
    const sdk = require(resolve(file))
    if (sdk.VENUE_BASE !== origin + api || typeof sdk.VenueClient !== 'function') throw Error()
    return sdk.VenueClient
  } finally {
    hooks.deregister()
  }
}

async function venueFetch(url, init, stage) {
  const target = new URL(url)
  const route = target.pathname.slice(api.length)
  if (target.origin !== origin || !target.pathname.startsWith(api + '/') ||
      !(init.method === 'GET' && [catalog, day].includes(route) ||
        init.method === 'POST' && ['/api/login', '/roleLogin'].includes(route))) throw Error()
  stage(route)
  const response = await fetch(target, {
    ...init, redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(12000)
  })
  stage(route + ' HTTP ' + response.status)
  if ([401, 403, 429].includes(response.status)) throw Error()
  const data = await response.json()
  const code = Number(data?.code)
  stage(route + ' HTTP ' + response.status + ' 业务码 ' + code)
  // 阻止 CLI 遇到 401 自动再次登录。只接受查询成功和明确的尚未放号。
  if (!response.ok || !(code === 200 || (route === day && code === 250))) throw Error()
  return { status: response.status, json: () => data }
}

function connect(VenueClient, account, stage) {
  // 密码和统一认证 Cookie 只交给 HTTPS 的 ZJUAM，不交给场馆客户端。
  let used = false
  const zjuam = {
    async loginService(target) {
      if (used || target !== service) throw Error()
      used = true
      const { ZJUAM } = createLibrary(transport())
      const cas = new ZJUAM(account.student, account.password)
      account = null
      const callback = new URL(await cas.loginSvc(service))
      if (callback.origin + callback.pathname !== service ||
          callback.username || callback.password || !callback.searchParams.get('ticket')) throw Error()
      return followCallback(callback, stage)
    }
  }
  const client = new VenueClient({
    zjuam, http: {}, fetch: (url, init) => venueFetch(url, init, stage)
  })
  return {
    query(params) {
      return availability.query(params, (path, values) => {
        if (path !== catalog && path !== day) throw Error()
        return client.request('GET', path, values)
      })
    }
  }
}

async function followCallback(url, stage) {
  const { createCookieJar, fetchWithCookie } = createLibrary({ URL, Headers, fetch })
  const jar = createCookieJar()
  for (let step = 1; step <= 4; step++) {
    stage('场馆单点登录回调 ' + step)
    const response = await fetchWithCookie(url.href, {
      redirect: 'manual', credentials: 'omit', signal: AbortSignal.timeout(12000)
    }, jar)
    stage('场馆单点登录回调 ' + step + ' HTTP ' + response.status)
    if (![301, 302, 303, 307, 308].includes(response.status) || !response.headers.has('location')) throw Error()
    const next = new URL(response.headers.get('location'), url)
    const known = ['tyys.zju.edu.cn', 'www.tyys.zju.edu.cn'].includes(next.hostname)
    if (!known || next.port || next.username || next.password || !['http:', 'https:'].includes(next.protocol)) throw Error()
    const route = next.pathname.split(';')[0]
    const fragment = new URLSearchParams(next.hash.slice(next.hash.indexOf('?') + 1))
    if (!next.searchParams.has('oauth_token') && fragment.has('oauth_token')) {
      next.searchParams.set('oauth_token', fragment.get('oauth_token'))
    }
    // 有授权结果时不再访问落地页面。这里只读取重定向，不加载页面脚本。
    if (next.searchParams.get('oauth_token')) return { url: next.href }
    stage('场馆回调 ' + step + ' 未到授权页')
    if (next.protocol !== 'http:' || !['/venue', '/venue/', '/venue/index.html',
      api + '/sso/manageLogin', api + '/sso/login', api + '/oauth/authorize'].includes(route)) throw Error()
    url = next
  }
  throw Error()
}

module.exports = { loadClient, connect }
