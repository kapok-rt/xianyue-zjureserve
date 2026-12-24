const session = require('../utils/session')
const { request } = require('../utils/read')
const TERMS = 'jsjy/jsjyjs/'
const PAGE_SIZE = 30

function next(params, fields) {
  return { ...params, view: 'terms', ...fields }
}

function today() {
  return new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
}

async function terms(params, client) {
  if (!params.year) {
    const years = await client.fetch(TERMS + 'cxKfjyXnList')
    if (!Array.isArray(years) || years.some(y => !/^\d{4}$/.test(y.xnm))) throw new Error('未能识别可借学年。')
    return {
      title: '教室借用', section: '选择学年', empty: '当前暂无开放学年',
      rows: years.sort((a,b) => Number(b.xnm) - Number(a.xnm)).map(({ xnm }) => ({
        title: xnm + '—' + (Number(xnm) + 1) + ' 学年',
        params: next(params, { year: String(xnm) })
      }))
    }
  }
  if (!params.term) {
    const list = await client.fetch(TERMS + 'cxKfjyXqList?xnm=' + encodeURIComponent(params.year))
    if (!Array.isArray(list)) throw new Error('未能识别开放学期。')
    return {
      title: '教室借用', section: params.year + ' 学年 · 选择学期', empty: '暂无开放学期',
      rows: list.map(t => {
        const start = String(t.kssj || '').slice(0, 10)
        const end = String(t.jssj || '').slice(0, 10)
        if (!start || !end || !t.xqm || !t.xqmmc) throw new Error('未能确认学期起止日期。')
        return { title: t.xqmmc, meta: start + ' 至 ' + end, status: end < today() ? '已结束' : '',
          params: end < today() ? null : next(params, { term: String(t.xqm), start, end }) }
      })
    }
  }
  if (!params.campus) {
    const result = await request({ url: 'https://jxzygl.zju.edu.cn/service-zypt/api/mhgl/common/queryCampusList' })
    if (String(result.code) !== '0' || !Array.isArray(result.data)) throw new Error('未能读取可选校区。')
    return {
      title: '教室借用', section: '选择校区',
      rows: result.data.map(c => ({
        title: c.XQMC, params: next(params, { campus: c.XQH_ID, campusName: c.XQMC })
      }))
    }
  }
  const start = params.start < today() ? today() : params.start
  if (start > params.end) throw new Error('该学期已结束，请返回选择其他学期。')
  if (!params.slot) {
    const tomorrow = new Date(Date.now() + 32 * 3600000).toISOString().slice(0, 10)
    const day = tomorrow >= start && tomorrow <= params.end ? tomorrow : start
    return { title: '查可借教室', section: params.campusName, rows: [],
      timeRange: { start, end: params.end, day, from: '09:00', to: '11:00' } }
  }
  const { day, from, to } = params.slot
  const validTime = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < start || day > params.end ||
    !validTime(from) || !validTime(to) || from >= to || Date.parse(day + 'T' + from + ':00+08:00') <= Date.now()) {
    throw new Error('请在学期内选择尚未开始的有效时间段。')
  }
  const page = params.page || 1
  const data = await client.fetch(TERMS + 'pagingJsxqxx', {
    page_num: page, page_size: PAGE_SIZE, jyfs: 1, sfkjy: 1,
    xnm: params.year, xqm: params.term, xqh_id: params.campus,
    jysj_list: [{ qssj: day + ' ' + from + ':00', jssj: day + ' ' + to + ':00' }]
  })
  if (!Array.isArray(data?.list)) throw new Error('未能读取教室列表。')
  const actions = []
  if (page > 1) actions.push({ label: '上一页', params: next(params, { page: page - 1 }) })
  if (Number(data.total) > page * PAGE_SIZE) actions.push({ label: '下一页', params: next(params, { page: page + 1 }) })
  return {
    title: '可借教室', section: params.campusName + ' · ' + day,
    note: from + '—' + to + (Number.isInteger(Number(data.total)) ? ' · 共 ' + data.total + ' 间' : '') +
      (actions.length ? ' · 第 ' + page + ' 页' : ''),
    empty: '该时段暂无符合条件的教室',
    actions,
    rows: data.list.map(room => ({
      params: room.jsxqxx_id ? { view: 'room', roomId: room.jsxqxx_id } : null,
      title: room.cdmc, meta: [room.jxlmc, room.jslxmc].filter(Boolean).join(' · '),
      status: room.zws ? room.zws + ' 座' : ''
    }))
  }
}

function query(params, firstClient) {
  return firstClient ? terms(params, firstClient) : session.authorized('classroom', client => terms(params, client))
}

module.exports = { query }
