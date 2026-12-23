const session = require('./session')

// 只登记已核对的读取操作。部分查询采用 POST，不能仅根据请求方法判断。
const classroom = 'https://jxzygl.zju.edu.cn/service-zypt/api/'
const library = 'https://booking.lib.zju.edu.cn'
const allowed = new Set([
  'GET ' + classroom + 'mhgl/common/queryCampusList',
  'GET ' + classroom + 'mhgl/common/queryClassRoomList',
  'POST ' + classroom + 'mhgl/common/querySelfRoomList',
  'GET ' + classroom + 'jcsj/jsxqxx/cxJsxqxxByJsxqxxId',
  'GET ' + classroom + 'jygl/jytz/cxJytz',
  ...['55986', '56251', '56255', 'zjgxqgjg_56626', 'zjdxtsgfwg_78772', '56252', '56253', '56254']
    .map(section => 'GET https://libweb.zju.edu.cn/' + section + '/list.htm'),
  'POST ' + library + '/api/Seminar/tree',
  'POST ' + library + '/reserve/index/index',
  'POST https://bccx.zju.edu.cn/schoolbus_wx/tool/stationList',
  'POST https://bccx.zju.edu.cn/schoolbus_wx/manage/searchLine',
  'GET https://tyys.zju.edu.cn/redir.php?catalog_id=172636'
])

function failure(code, text) {
  const error = new Error(text)
  error.code = code
  return error
}

function request({ url, method = 'GET', data, header, responseType = 'text' }) {
  if (!allowed.has(method + ' ' + url)) {
    return Promise.reject(failure('UNSUPPORTED', '当前版本不支持此操作。'))
  }
  return send({ url, method, data, header, responseType })
}

function send({ url, method, data, header, responseType = 'text' }) {
  return new Promise((resolve, reject) => {
    wx.request({
      url, method, data, header, responseType, timeout: 12000,
      success({ statusCode, data: body }) {
        if (statusCode === 401 || statusCode === 403) {
          reject(failure('AUTH', '此项查询需要原平台的登录或访问权限。'))
        } else if (statusCode !== 200 || body == null) {
          reject(failure('HTTP', '查询未成功（' + statusCode + '），请稍后重试。'))
        } else {
          resolve(body)
        }
      },
      fail({ errMsg }) {
        if (/domain list|not in domain|url not in|合法域名/i.test(errMsg)) {
          reject(failure('DOMAIN', '此小程序尚未配置该平台的请求域名。'))
        } else if (/ssl|certificate|tls/i.test(errMsg)) {
          reject(failure('TLS', '无法建立安全连接，请使用校方入口。'))
        } else {
          reject(failure('NETWORK', /timeout/i.test(errMsg) ? '查询超时，请稍后重试。' : '暂时无法连接，请检查网络后重试。'))
        }
      }
    })
  })
}

// 需要个人会话的请求不能从公开入口发送。主机和路径均由本地代码指定。
const privateReads = new Map([
  ['library', {
    origin: library,
    paths: new Map([['/reserve/index/list', 0], ['/api/Seat/date', 1], ['/api/Seat/seat', 1],
      ['/api/Seminar/v1seminar', 1]])
  }],
  ['bus', {
    origin: 'https://car.zju.edu.cn',
    paths: new Map([['/platform/car/station/select', 0], ['/platform/ticket/search', 0],
      ['/platform/ticket/ticketsLeft', 0]])
  }]
])

async function readPrivate(platform, path, data, firstClient) {
  const source = privateReads.get(platform)
  if (!source || !source.paths.has(path)) throw failure('UNSUPPORTED', '不支持此项查询。')
  async function query(client) {
    const isLibrary = platform === 'library'
    let body
    if (isLibrary) {
      const response = await client.fetch(source.origin + path, {
        method: 'POST', body: JSON.stringify(data)
      })
      if (response.status === 401 || response.status === 403) throw failure('AUTH', '登录已失效。')
      if (response.status !== 200) throw failure('HTTP', '图书馆查询失败，请稍后重试。')
      body = await response.json()
    } else {
      const form = path !== '/platform/ticket/ticketsLeft'
      body = await send({
        url: source.origin + path, method: 'POST', data,
        header: {
          Authorization: client,
          'content-type': form ? 'application/x-www-form-urlencoded' : 'application/json'
        }
      })
    }
    if (!body) throw failure('QUERY', '平台未返回查询结果。')
    const code = String(isLibrary ? body.code : body.success)
    if (code === (isLibrary ? '10001' : '4')) throw failure('AUTH', '登录已失效。')
    if (code !== String(source.paths.get(path)) || body.data == null) {
      throw failure('QUERY', '平台没有返回有效的查询结果。')
    }
    return body.data
  }
  if (firstClient && ((platform === 'library' && ['/reserve/index/list', '/api/Seminar/v1seminar'].includes(path)) ||
      (platform === 'bus' && path === '/platform/car/station/select'))) return query(firstClient)
  return session.authorized(platform, query)
}

module.exports = { request, readPrivate }
