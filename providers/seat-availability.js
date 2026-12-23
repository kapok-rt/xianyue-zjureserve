const { request, readPrivate } = require('../utils/read')

function enabled(value) {
  return [true, 1, '1', 'true', 'yes'].includes(value)
}

function invalid(part) {
  throw new Error('图书馆返回的' + part + '格式无法识别，请稍后重试。')
}

function text(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : ''
}

function identifier(value, part) {
  if ((typeof value !== 'string' && typeof value !== 'number') || !String(value).trim()) invalid(part)
  return String(value)
}

function child(params, values) {
  return { ...params, ...values, view: 'availability' }
}

async function metadata() {
  const body = await request({
    url: 'https://booking.lib.zju.edu.cn/reserve/index/index', method: 'POST', data: { id: 1 }
  })
  const data = body.data
  if (String(body.code) !== '0') invalid('座位目录')
  if (!data || !Array.isArray(data.date) || !Array.isArray(data.premises)) invalid('日期与馆舍')
  return data
}

async function dates(params) {
  const data = await metadata()
  return {
    title: '座位余量',
    section: '选择日期',
    empty: '暂无可查询日期',
    rows: data.date.map(item => {
      const day = text(typeof item === 'string' ? item : item && (item.day || item.date))
      if (!day) invalid('日期')
      return { title: day, params: child(params, { day }) }
    })
  }
}

async function halls(params) {
  const data = await metadata()
  if (!data.date.some(item => (typeof item === 'string' ? item : item && (item.day || item.date)) === params.day)) {
    throw new Error('该日期已不在查询范围内，请返回重新选择。')
  }
  return {
    title: '选择馆舍',
    section: params.day,
    empty: '暂无可查询馆舍',
    rows: data.premises.map(item => {
      if (!item || !text(item.name)) invalid('馆舍')
      const hallId = identifier(item.id, '馆舍')
      return { title: text(item.name), params: child(params, { hallId, hallName: text(item.name) }) }
    })
  }
}

async function areas(params, firstClient) {
  const page = params.page == null ? 1 : Number(params.page)
  if (!Number.isInteger(page) || page < 1) throw new Error('请选择有效的区域页码。')
  const data = await readPrivate('library', '/reserve/index/list', {
    id: 1,
    date: params.day,
    premisesIds: [String(params.hallId)],
    categoryIds: ['1'],
    size: 50,
    page
  }, firstClient)
  if (!data || !Array.isArray(data.list)) invalid('区域列表')
  const totalPage = Number(data.totalPage)
  const more = totalPage > 0 ? page < totalPage : data.list.length === 50
  const actions = []
  if (page > 1) actions.push({ label: '上一页', params: child(params, { page: page - 1 }) })
  if (more) actions.push({ label: '下一页', params: child(params, { page: page + 1 }) })
  return {
    title: params.hallName || '选择区域',
    section: params.day + (totalPage > 1 ? ' · 第 ' + page + '/' + totalPage + ' 页' : ''),
    empty: '该日期暂无可查询区域',
    actions,
    rows: data.list.map(item => {
      if (!item) invalid('区域')
      const areaId = identifier(item.id, '区域')
      const areaName = text(item.nameMerge) || text(item.name)
      if (!areaName) invalid('区域名称')
      return { title: areaName, params: child(params, { areaId, areaName }) }
    })
  }
}

async function segments(params) {
  const data = await readPrivate('library', '/api/Seat/date', { build_id: params.areaId })
  if (!Array.isArray(data)) invalid('时段列表')
  data.forEach(item => {
    if (!item || !text(item.day) || !Array.isArray(item.times)) invalid('时段列表')
  })
  const selected = data.find(item => item.day === params.day)
  return {
    title: params.areaName || '选择时段',
    section: params.day,
    empty: '该区域在所选日期暂无可查询时段',
    rows: (selected ? selected.times : []).filter(item => {
      if (!item || item.status == null) invalid('时段')
      return enabled(item.status)
    }).map(item => {
      const segment = identifier(item.id, '时段')
      const startTime = text(item.start)
      const endTime = text(item.end)
      if (!startTime || !endTime) invalid('时段时间')
      return {
        title: startTime + '—' + endTime,
        params: child(params, { segment, startTime, endTime })
      }
    })
  }
}

async function seats(params) {
  if (!text(params.startTime) || !text(params.endTime)) throw new Error('请返回重新选择查询时段。')
  const data = await readPrivate('library', '/api/Seat/seat', {
    area: params.areaId,
    segment: params.segment,
    day: params.day,
    startTime: params.startTime,
    endTime: params.endTime
  })
  if (!Array.isArray(data)) invalid('座位列表')
  const available = []
  data.forEach(item => {
    if (!item || item.status == null || !['string', 'number', 'boolean'].includes(typeof item.status) ||
      item.status === '') invalid('座位状态')
    if (!enabled(item.status)) return
    const name = text(item.name) || (item.no == null ? '' : identifier(item.no, '座位名称'))
    if (!name) invalid('座位名称')
    available.push({ title: name, status: '空闲' })
  })
  return {
    title: params.areaName || '座位余量',
    section: '空闲 ' + available.length + ' 座',
    note: params.day + ' · ' + params.startTime + '—' + params.endTime,
    empty: '该时段暂无空闲座位',
    rows: available
  }
}

async function query(params = {}) {
  if (!params.day) return dates(params)
  if (!params.hallId) return halls(params)
  if (!params.areaId) return areas(params)
  if (!params.segment) return segments(params)
  return seats(params)
}

module.exports = { query, areas }
