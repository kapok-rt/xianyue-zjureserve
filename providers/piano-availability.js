const session = require('../utils/session')
const { app } = require('../utils/service-login')
const forms = {
  campus: 'FORM_FAAB321A99974383A8BEE622FD70199E',
  room: 'FORM_F34FD418D5F3466CB1E60DB9FFEAE437',
  rule: 'FORM_3CDE21F9C10143389BA913A3C7A87AA6'
}

function value(field) {
  return field && typeof field === 'object' ? field.value : field
}

async function form(client, name) {
  const result = await client.fetch('form/advancedSearch.json?appType=' + app +
    '&formUuid=' + forms[name] + '&currentPage=1&pageSize=100&conditionType=AND')
  const list = result.result && result.result.data
  if (!Array.isArray(list)) throw new Error('琴房平台未返回有效目录。')
  return list
}

function dates(rule) {
  const now = new Date(Date.now() + 8 * 3600000)
  const days = Number(rule.advance_days)
  const opens = String(rule.advance_open_time || '').slice(0, 5)
  if (!Number.isInteger(days) || days < 0 || days > 31 || !/^\d\d:\d\d$/.test(opens)) {
    throw new Error('未能确认琴房放号时间。')
  }
  const last = days - (now.toISOString().slice(11, 16) < opens ? 1 : 0)
  return Array.from({ length: last + 1 }, (_, i) => new Date(now.getTime() + i * 86400000).toISOString().slice(0, 10))
}

function minutes(time) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::00)?$/.exec(time)
  return match ? Number(match[1]) * 60 + Number(match[2]) : NaN
}

function clock(n) {
  return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
}

function ranges(room, day) {
  const result = []
  const close = minutes(room.close_time)
  const now = Date.now()
  for (let start = minutes(room.open_time); start + 60 <= close; start += 60) {
    if (Date.parse(day + 'T' + clock(start) + ':00+08:00') <= now) continue
    result.push({ startTime: clock(start), endTime: clock(start + 60) })
  }
  return result
}

async function lookup(params, client) {
  if (!params.campusId) {
    const campuses = await form(client, 'campus')
    return {
      title: '琴房空档', section: '选择校区',
      rows: campuses.filter(c => c.campus_name && c.formInstId).map(c => ({
        title: c.campus_name, params: { view: 'availability', campus: c.campus_name, campusId: c.formInstId }
      }))
    }
  }
  const rule = (await form(client, 'rule')).find(r => value(r.rule_type) === 'normal' &&
    value(r.status) === 'published' && (!value(r.apply_scope) || value(r.apply_scope) === 'all'))
  if (!rule) throw new Error('当前未公布普通琴房预约规则。')
  const days = dates(rule)
  if (!params.day) {
    return { title: params.campus, section: '选择日期', rows: days.map(day => ({ title: day, params: { ...params, day } })) }
  }
  if (!days.includes(params.day)) throw new Error('日期已过期，请返回重新选择。')
  const rooms = (await form(client, 'room')).filter(r => r.campus_id === params.campusId &&
    r.formInstId && r.room_name && value(r.status) === 'active')
  if (!rooms.length) return { title: params.campus, section: params.day, rows: [], empty: '该校区暂无开放琴房' }
  const targets = rooms.map(r => ({ roomId: r.formInstId, ranges: ranges(r, params.day) })).filter(r => r.ranges.length)
  if (!targets.length) return { title: params.campus, section: params.day, rows: [], empty: '当天暂无可查的后续时段' }
  const body = await client.fetch('functions/mobile_booking_query_service/invoke.json', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: {
      action: 'get_availability', date: params.day,
      rooms: targets
    } })
  })
  const list = body.data && body.data.result && body.data.result.availability
  if (!Array.isArray(list)) throw new Error('琴房平台未返回时段。')
  return {
    title: params.campus, section: params.day,
    rows: targets.map(target => {
      const room = rooms.find(r => r.formInstId === target.roomId)
      const records = list.filter(item => item.room_id === target.roomId && item.use_date === params.day)
      const slots = []
      let unknown = 0
      for (const { startTime, endTime } of target.ranges) {
        const record = records.find(r => minutes(r.start_time) === minutes(startTime) && minutes(r.end_time) === minutes(endTime))
        const status = record && value(record.slot_status)
        if (status === 'available') slots.push(startTime + '—' + endTime)
        else if (!['booked', 'occupied', 'admin_occupy'].includes(status)) unknown++
      }
      return {
        title: room.room_name,
        meta: [value(room.requires_approval) === 'yes' ? '需审批' : '', unknown ? unknown + ' 个时段待确认' : ''].filter(Boolean).join(' · '),
        detail: slots.join('、'), status: slots.length ? slots.length + ' 段空闲' : unknown ? '待确认' : '暂无空档'
      }
    })
  }
}

function query(params = {}, firstClient) {
  return firstClient ? lookup(params, firstClient) : session.authorized('piano', client => lookup(params, client))
}

module.exports = { query }
