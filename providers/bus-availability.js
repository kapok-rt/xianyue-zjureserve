const { readPrivate } = require('../utils/read')

const DAY = 24 * 60 * 60 * 1000
const CHINA_OFFSET = 8 * 60 * 60 * 1000
const PRIVATE_FIELD = /token|authorization|cookie|session|password|secret|ticketCode|qr|encrypt|user|person|student|phone|mobile|identity|idCard|bcReserveId/i

function rideDates() {
  const now = Date.now()
  return [0, 1, 2, 3].map(offset => new Date(now + CHINA_OFFSET + offset * DAY).toISOString().slice(0, 10))
}

// 车次仅经逻辑层 params 交接，不放入页面 data 或模块级缓存。
function publicTrip(value) {
  if (Array.isArray(value)) return value.map(publicTrip)
  if (!value || typeof value !== 'object') return value
  const result = {}
  Object.keys(value).forEach(key => {
    if (!PRIVATE_FIELD.test(key) && key !== '__proto__' && key !== 'constructor' && key !== 'prototype') {
      result[key] = publicTrip(value[key])
    }
  })
  return result
}

function departureTime(trip, time) {
  const value = String(trip.timeSort || trip.originTime || '')
  if (!/^\d{2}:\d{2}(?::\d{2})?$/.test(value)) return null
  return Date.parse(time + 'T' + value + (value.length === 5 ? ':00' : '') + '+08:00')
}

function openForQuery(trip, time) {
  const departure = departureTime(trip, time)
  if (departure === null) return true
  const now = Date.now()
  return departure > now && departure <= now + 3 * DAY
}

function tripRow(trip, time) {
  const times = [trip.originTime, trip.destinationTime].filter(Boolean).join('—')
  return {
    title: String(trip.bcName || '班车'),
    meta: times + (trip.estimate ? ' · 预估' : ''),
    detail: `${time} · ${String(trip.originName)} → ${String(trip.destinationName)}`
  }
}

// 站点选择器返回校区名，班次可返回更具体的停靠点，如“玉泉校区则通楼北侧”。
function validTrip(trip) {
  return trip && typeof trip.originName === 'string' && trip.originName.trim() &&
    typeof trip.destinationName === 'string' && trip.destinationName.trim() && trip.bcName
}

async function stations(originName, firstClient) {
  const data = await readPrivate('bus', '/platform/car/station/select', {}, firstClient)
  if (!Array.isArray(data) || data.some(station => !station || station.id == null || typeof station.name !== 'string' || !station.name.trim())) {
    throw new Error('班车站点格式无法识别，请稍后重试。')
  }
  if (originName && !data.some(station => station.name === originName)) {
    throw new Error('该起点已不在站点目录中，请返回重新选择。')
  }
  return data.filter(station => station.name !== originName)
}

async function query(params = {}, firstClient) {
  const { originName, destinationName, time, trip } = params
  if (!originName || !destinationName) {
    if (!originName && destinationName) throw new Error('请先选择起点。')
    const list = await stations(originName, firstClient)
    return {
      title: originName ? '选择终点' : '选择起点',
      section: originName || '',
      rows: list.map(station => ({
        title: station.name,
        params: originName
          ? { view: 'booking', originName, destinationName: station.name }
          : { view: 'booking', originName: station.name }
      }))
    }
  }

  if (typeof originName !== 'string' || typeof destinationName !== 'string' || originName === destinationName) {
    throw new Error('请选择不同的起点和终点。')
  }
  const section = `${originName} → ${destinationName}`
  const dates = rideDates()
  if (!time) {
    return {
      title: '选择乘车日',
      section,
      rows: dates.map(date => ({
        title: date,
        params: { view: 'booking', originName, destinationName, time: date }
      }))
    }
  }
  if (!dates.includes(time)) throw new Error('该乘车日已超出近期查询范围，请返回重新选择。')

  if (trip) {
    if (!validTrip(trip)) {
      throw new Error('车次信息无法识别，请返回重新查询。')
    }
    if (!openForQuery(trip, time)) throw new Error('该车次已不在发车前72小时内，请返回重新选择。')
    const data = await readPrivate('bus', '/platform/ticket/ticketsLeft', { ...publicTrip(trip), time })
    const surplus = data && data.surplusTicket
    if ((typeof surplus !== 'number' && typeof surplus !== 'string') || String(surplus).trim() === '' || !Number.isSafeInteger(Number(surplus)) || Number(surplus) < 0) {
      throw new Error('该车次余票格式无法识别，请下拉刷新重试。')
    }
    return {
      title: '本部班车余票',
      section,
      rows: [{ ...tripRow(trip, time), status: `可约余票 ${Number(surplus)} 张` }]
    }
  }

  const data = await readPrivate('bus', '/platform/ticket/search', { originName, destinationName, time })
  if (!Array.isArray(data) || !data.every(validTrip)) {
    throw new Error('班车车次格式无法识别，请稍后重试。')
  }
  return {
    title: '选择班次',
    section,
    empty: '该日期暂无发车前72小时内的班次',
    rows: data.filter(item => openForQuery(item, time)).map(item => ({
      ...tripRow(item, time),
      status: /^\d+$/.test(String(item.seat)) ? '剩余座位 ' + item.seat : '查询余票',
      params: { view: 'booking', originName, destinationName, time, trip: publicTrip(item) }
    }))
  }
}

module.exports = { query }
