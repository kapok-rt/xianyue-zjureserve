const { request } = require('../utils/read')

const base = 'https://jxzygl.zju.edu.cn/service-zypt/api/'

async function read(path, data = {}, method = 'GET') {
  const res = await request({ url: base + path, method, data })
  if (String(res.code) === '2' || res.message === 'unauthenticated') {
    const err = new Error('查询此项信息需要登录教学资源管理平台。')
    err.code = 'AUTH'
    throw err
  }
  if (String(res.code) !== '0' || !res.data) throw new Error('教室平台未返回查询结果。')
  return res.data
}

const borrow = { label: '教室借用须知', params: { view: 'rules' } }
const terms = { label: '查可借教室', params: { view: 'terms' } }

async function roomDetail(id) {
  const room = await read('jcsj/jsxqxx/cxJsxqxxByJsxqxxId', { jsxqxxId: id })
  if (!room.cdmc || room.jsxqxx_id !== id) throw new Error('教室信息已更新，请返回重新查询。')
  const location = [room.xqmc, room.jxlmc, room.lch && room.lch + ' 层'].filter(Boolean).join(' · ')
  const fields = [
    ['教室类型', room.jslxmc && room.jslxmc.replace(/;/g, '、')],
    ['座位数', room.zws], ['考试座位数', room.kszws],
    ['阶梯教室', room.sfjtjsmc], ['投影仪数量', room.tyysl], ['黑板数量', room.hbsl],
    ['允许借用', room.sfkjymc]
  ]
  return {
    title: room.cdmc, section: '教室信息', note: location,
    rows: fields.filter(([, value]) => value != null && value !== '').map(([title, value]) => ({
      title, detail: String(value)
    })),
    actions: [borrow]
  }
}

async function query(params = {}) {
  const { view, campus, building } = params
  if (view === 'room') return roomDetail(params.roomId)
  if (view === 'rules') {
    const { jytznr } = await read('jygl/jytz/cxJytz')
    if (typeof jytznr !== 'string') throw new Error('暂时读不到借用须知。')
    const rules = jytznr.replace(/<\/(p|li)>|<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '').replace(/&nbsp;|&#160;/gi, ' ').replace(/&amp;/g, '&')
    return {
      title: '公共教室借用须知', actions: [terms],
      rows: rules.split('\n').map(line => line.trim()).filter(Boolean).map(title => ({ title }))
    }
  }
  if (view === 'terms') return require('./borrow').query(params)
  if (!campus) {
    const list = await read('mhgl/common/queryCampusList')
    if (!Array.isArray(list)) throw new Error('未能读取校区目录。')
    return {
      title: '公共教室', section: '查自习教室 · 选择校区', actions: [terms, borrow],
      rows: list.map(item => ({ title: item.XQMC, params: { campus: item.XQH_ID, name: item.XQMC } }))
    }
  }
  if (!building) {
    const list = await read('mhgl/common/queryClassRoomList', { xqh_id: campus })
    if (!Array.isArray(list)) throw new Error('未能读取教学楼目录。')
    return {
      title: params.name, section: '自习教学楼',
      rows: list.map(b => ({ title: b.JXLMC, params: { campus, building: b.JXLDM, name: b.JXLMC } }))
    }
  }
  const page = params.page || 1
  const size = 50
  const result = await read('mhgl/common/querySelfRoomList',
    { xqh_id: campus, jxldm: building, page_num: page, page_size: size }, 'POST')
  if (!Array.isArray(result.list)) throw new Error('自习教室数据格式有变，请在教室平台核对。')
  const rows = result.list.map(room => ({
    params: room.jsxqxx_id ? { view: 'room', roomId: room.jsxqxx_id } : null,
    title: room.cdmc, status: room.ztmc || '状态未知',
    meta: [room.zws ? '座位数 ' + room.zws : '', room.zzl != null && room.zzl !== '' ? '占有率 ' + room.zzl : ''].filter(Boolean).join('   ·   ')
  }))
  return {
    title: params.name, section: '自习教室',
    note: '占有率来自教室平台，不代表可借时段。', rows,
    empty: '这栋楼当前没有公布自习教室，请换一栋楼查看。',
    actions: result.total > size * page ? [{ label: '下一页', params: { ...params, page: page + 1 } }] : []
  }
}

module.exports = { query }
