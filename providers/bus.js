const snapshot = require('./bus-snapshot')
const { request } = require('../utils/read')

const weekdays = ['一', '二', '三', '四', '五', '六', '日']

function formatTime(value) {
  const digits = String(value || '').padStart(4, '0')
  return /^\d{4}$/.test(digits)
    ? `${digits.slice(0, 2)}:${digits.slice(2)}`
    : String(value || '未公布')
}

function formatCycle(value) {
  const days = String(value || '').split(',').map(Number)
  if (days.join(',') === '1,2,3,4,5') return '周一至周五'
  if (days.join(',') === '1,2,3,4,5,6,7') return '每天'
  if (days.join(',') === '6,7') return '周六、周日'
  return days.map(day => `周${weekdays[day - 1] || day}`).join('、')
}

function options(key) {
  return Array.from(new Set(snapshot.routes.map(route => String(route[key]))))
    .sort((a, b) => a.localeCompare(b, 'zh-CN'))
    .map(value => ({ label: value, value }))
}

function internationalAuthError() {
  const error = new Error('海宁班车查询需要有资格的校园账号登录；请在官方海宁班车入口查询。')
  error.code = 'AUTH'
  return error
}

async function traffic(path, data = {}) {
  const result = await request({
    url: 'https://bccx.zju.edu.cn/schoolbus_wx/' + path,
    method: 'POST', data, header: { 'content-type': 'application/x-www-form-urlencoded' }
  })
  if (result.success !== true || !Array.isArray(result.data)) {
    throw new Error('班车查询未返回有效数据，请稍后重试。')
  }
  return result.data
}

function liveStatus(line) {
  if (String(line.is_now) === 'false') return '暂未发车'
  if (String(line.is_now) !== 'true') return ''
  if (line.runBusInfo === null) return '已过站'
  const next = line.runBusInfo && line.runBusInfo[0]
  if (!next) return ''
  return [next.near_distance != null ? next.near_distance + ' 站' : '',
    next.about_minute != null ? '约 ' + next.about_minute + ' 分钟' : ''].filter(Boolean).join(' · ')
}

async function currentRoutes({ origin, destination, stations }, refresh) {
  if (!destination) {
    if (!stations || refresh) {
      const list = await traffic('tool/stationList')
      stations = Array.from(new Set(list.map(item => item.station_alias).filter(Boolean)))
      if (!stations.length) throw new Error('未能读取班车站点。')
    }
    if (origin && !stations.includes(origin)) throw new Error('起点已变更，请返回重新选择。')
    return {
      title: '当前班次', section: origin ? origin + ' · 选择终点' : '选择起点',
      rows: stations.filter(name => name !== origin).map(name => ({
        title: name,
        params: origin ? { view: 'current', origin, destination: name } : { view: 'current', origin: name, stations }
      }))
    }
  }
  const now = new Date(Date.now() + 8 * 3600000).toISOString()
  const date = now.slice(0, 10)
  const time = now.slice(11, 16)
  const lines = await traffic('manage/searchLine', { begin_station: origin, end_station: destination, date, time })
  return {
    title: '当前班次', section: origin + ' → ' + destination,
    note: date + ' ' + time + ' 查询 · 下拉刷新。经停班车的终点可能不同，请核对乘车备注。',
    empty: '当前未查到匹配班次。可返回更换站点或查阅时刻表。',
    rows: lines.map(line => {
      if (!line.bc_name) throw new Error('未能识别班次，请稍后重试。')
      return { title: line.bc_name, status: liveStatus(line), detail: line.memo || '' }
    })
  }
}

async function query(params = {}, { refresh } = {}) {
  if (params.view === 'current') return currentRoutes(params, refresh)
  // 两个预约查询服务于 2026-12-23 匿名 HTTPS 实测均返回 401。
  // 班次定义不包含个人资格或当日余票。
  if (params.view === 'booking') return require('./bus-availability').query(params)
  if (params.view === 'international') throw internationalAuthError()

  const note = `${snapshot.observed_date} 公开时刻表，仅供查阅。实际开行和余票以校方为准。`
  if (params.view === 'detail') {
    const route = snapshot.routes.find(item => String(item.id) === String(params.id))
    if (!route) throw new Error('未找到这班车，请返回班车列表重新选择。')
    return {
      title: String(route.busName),
      note,
      rows: [{
        title: `${route.startStationName} → ${route.endStationName}`,
        meta: `${formatTime(route.startTime)} 发车 · ${formatTime(route.endTime)} 到达 · ${formatCycle(route.cycle)}`,
        detail: [route.lineName, route.remark].filter(Boolean).join('\n'),
        status: '历史时刻表'
      }],
      actions: [{ label: '本部余票入口', params: { view: 'booking' } }]
    }
  }

  return {
    title: '校区班车', section: '离线时刻表',
    note,
    rows: snapshot.routes.slice().sort((a, b) => Number(a.startTime) - Number(b.startTime)).map(route => ({
      title: `${route.startStationName} → ${route.endStationName}`,
      meta: `${formatTime(route.startTime)}—${formatTime(route.endTime)} · ${formatCycle(route.cycle)}`,
      detail: String(route.busName),
      tags: { origin: String(route.startStationName), destination: String(route.endStationName) },
      params: { view: 'detail', id: String(route.id) }
    })),
    filters: [
      { key: 'origin', label: '起点', options: options('startStationName') },
      { key: 'destination', label: '终点', options: options('endStationName') }
    ],
    actions: [
      { label: '查当前班次', params: { view: 'current' } },
      { label: '本部余票入口', params: { view: 'booking' } },
      { label: '海宁余票入口', params: { view: 'international' } }
    ]
  }
}

module.exports = { query }
