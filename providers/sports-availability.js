function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function invalid(part) {
  const error = new Error('体育场馆返回的' + part + '不完整，暂时无法判断空档。')
  error.code = 'DATA'
  throw error
}

function record(value) {
  return value && typeof value === 'object' && !Array.isArray(value)
}

function identifier(value, part) {
  if (!['string', 'number'].includes(typeof value) || !String(value).trim()) invalid(part)
  return String(value).trim()
}

function date(value) {
  const day = text(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) invalid('日期')
  const parsed = new Date(day + 'T00:00:00+08:00')
  if (!Number.isFinite(parsed.getTime()) || new Date(parsed.getTime() + 8 * 3600000).toISOString().slice(0, 10) !== day) invalid('日期')
  return day
}

function child(values) {
  return { view: 'availability', ...values }
}

async function catalog(params, read) {
  const data = await read('/api/reservation/campus/venue/info', {})
  if (!record(data) || !data.venueSiteInfo || typeof data.venueSiteInfo !== 'object') invalid('场馆目录')
  const sites = new Map()
  function visit(value) {
    if (Array.isArray(value)) return value.forEach(visit)
    if (!record(value)) return
    if (value.siteName != null && value.id != null) {
      if (Number(value.isArt) === 1 || Number(value.isSupportReservation) !== 1) return
      const venueSiteId = identifier(value.id, '场馆编号')
      const siteName = text(value.siteName)
      if (!siteName) invalid('场馆名称')
      const campus = text(value.campusName)
      const sport = text(value.sportName) || (siteName.match(/羽毛球|网球|足球|篮球|游泳|健身|乒乓球/) || [''])[0]
      sites.set(venueSiteId, { venueSiteId, siteName, campus, sport, venue: text(value.venueName) })
      return
    }
    Object.values(value).forEach(visit)
  }
  visit(data.venueSiteInfo)
  const rows = Array.from(sites.values()).filter(site =>
    (!params.campus || site.campus === params.campus) && (!params.sport || site.sport === params.sport)
  ).map(site => ({
    title: site.siteName,
    meta: [site.campus, site.venue, site.sport].filter(Boolean).join(' · '),
    tags: { campus: site.campus, sport: site.sport },
    params: child({ venueSiteId: site.venueSiteId, siteName: site.siteName,
      location: [site.campus, site.venue].filter(Boolean).join(' · ') })
  }))
  const options = key => Array.from(new Set(rows.map(row => row.tags[key]).filter(Boolean)))
    .map(value => ({ label: value, value }))
  return {
    title: '体育空档', section: '选择场馆', empty: '暂无符合条件的可预约体育场馆', rows,
    filters: [
      { key: 'campus', label: '校区', options: options('campus') },
      { key: 'sport', label: '运动', options: options('sport') }
    ]
  }
}

async function dayInfo(venueSiteId, day, read) {
  const data = await read('/api/reservation/day/info', { venueSiteId, searchDate: day })
  if (!record(data)) invalid('日余量')
  if (Number(data.notReserveType) === 1) {
    const error = new Error('场馆平台提示无权限预约该时段，无法确认可用空档，请联系场馆管理方。')
    error.code = 'FORBIDDEN'
    throw error
  }
  return data
}

function notReleased(data) {
  return data.notReleased === true || data.notReleased === 1 || data.notReleased === '1'
}

function dates(params) {
  const venueSiteId = identifier(params.venueSiteId, '场馆编号')
  // 日查询只返回所查日期，不能把今天的响应当成可选日期全集。
  // 这里列出一周的查询入口，放号与空档一律以所选当天的响应为准。
  const local = Date.now() + 8 * 3600000
  const days = Array.from({ length: 7 }, (_, i) => new Date(local + i * 86400000).toISOString().slice(0, 10))
  return {
    title: text(params.siteName) || '体育空档', section: '选择查询日期', note: params.location,
    rows: days.map(day => ({ title: day, params: child({ ...params, venueSiteId, day }) }))
  }
}

function time(value) {
  const match = text(value).match(/(?:^|[ T])(\d{2}:\d{2})(?::(\d{2}))?$/)
  if (!match || Number(match[1].slice(0, 2)) > 23 || Number(match[1].slice(3)) > 59 || Number(match[2] || 0) > 59) invalid('时段时间')
  return match[1] + ':' + (match[2] || '00')
}

async function availability(params, read) {
  const day = date(params.day)
  const venueSiteId = identifier(params.venueSiteId, '场馆编号')
  const data = await dayInfo(venueSiteId, day, read)
  const result = { title: text(params.siteName) || '体育空档', note: params.location, section: day, rows: [] }
  if (notReleased(data)) return { ...result, empty: '该日期尚未放号' }
  if (!Array.isArray(data.reservationDateList) || !record(data.reservationDateSpaceInfo) ||
      !Array.isArray(data.reservationDateSpaceInfo[day])) invalid('目标日期时段')
  const groups = new Map()
  let slotCount = 0
  let futureCount = 0
  const now = Date.now()
  const startFilter = params.startTime ? time(params.startTime) : ''
  const endFilter = params.endTime ? time(params.endTime) : ''
  if ((endFilter && !startFilter) || (endFilter && startFilter >= endFilter)) throw new Error('请选择有效的起止时段。')
  data.reservationDateSpaceInfo[day].forEach(space => {
    if (!record(space)) invalid('场地')
    Object.values(space).forEach(slot => {
      if (!record(slot)) return
      if (slot.reservationStatus == null) {
        if (slot.startDate != null || slot.endDate != null) invalid('时段状态')
        return
      }
      if (!['string', 'number'].includes(typeof slot.reservationStatus) || String(slot.reservationStatus).trim() === '' ||
          !Number.isFinite(Number(slot.reservationStatus))) invalid('时段状态')
      const spaceId = identifier(space.id, '场地编号')
      const spaceName = text(space.spaceName)
      if (!spaceName) invalid('场地名称')
      const start = time(slot.startDate)
      const end = time(slot.endDate)
      if (start >= end) invalid('时段起止时间')
      slotCount += 1
      if (new Date(day + 'T' + start + '+08:00').getTime() <= now) return
      if (startFilter && (endFilter ? start < startFilter || end > endFilter : start !== startFilter)) return
      futureCount += 1
      if (Number(slot.reservationStatus) !== 1) return
      const key = start + '/' + end
      if (!groups.has(key)) groups.set(key, { start, end, spaces: new Map() })
      groups.get(key).spaces.set(spaceId, spaceName)
    })
  })
  result.rows = Array.from(groups.values()).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end))
    .map(group => ({
      title: group.start.slice(0, 5) + '—' + group.end.slice(0, 5),
      status: group.spaces.size + ' 片可用',
      detail: Array.from(group.spaces.values()).join('、')
    }))
  result.empty = !slotCount ? '该日期尚未发布时段' :
    !futureCount ? '暂无符合条件的未开始时段' : '所选时段暂无可用场地'
  return result
}

async function query(params = {}, read) {
  if (typeof read !== 'function') throw new Error('体育空档只读连接尚未配置。')
  if (!params.venueSiteId) return catalog(params, read)
  if (!params.day) return dates(params)
  return availability(params, read)
}

module.exports = { query }
