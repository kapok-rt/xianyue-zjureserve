const { request, readPrivate } = require('../utils/read')
const BASE = 'https://booking.lib.zju.edu.cn'
let roomTree

async function tree(path) {
  const body = await request({ url: BASE + path, method: 'POST', data: {} })
  if (body && String(body.code) === '10001') {
    const error = new Error('请先在图书馆官方预约平台登录后查询。')
    error.code = 'AUTH'
    throw error
  }
  if (!body || String(body.code) !== '1' || !Array.isArray(body.data)) {
    throw new Error('图书馆返回的目录格式无法识别。')
  }
  return body.data
}

function findNode(nodes, id) {
  for (const node of nodes) {
    if (String(node.id) === String(id)) return node
    const found = findNode(Array.isArray(node.children) ? node.children : [], id)
    if (found) return found
  }
  return null
}

async function query(params = {}, options = {}) {
  if (params.roomId) return schedule(params)
  if (!roomTree || options.refresh) {
    const pending = tree('/api/Seminar/tree')
    roomTree = pending
    pending.catch(() => { if (roomTree === pending) roomTree = null })
  }
  const roots = await roomTree
  const selected = params.nodeId ? findNode(roots, params.nodeId) : null
  if (params.nodeId && !selected) throw new Error('该区域已不在当前目录中，请返回重新选择。')
  const nodes = selected ? (Array.isArray(selected.children) ? selected.children : []) : roots
  const rows = nodes.map(node => {
    if (node.id == null || typeof node.name !== 'string') {
      throw new Error('图书馆返回的区域字段无法识别。')
    }
    const children = Array.isArray(node.children) ? node.children : []
    const row = {
      title: node.name,
      meta: node.nameMerge !== node.name ? node.nameMerge : '',
      status: children.length ? children.length + ' 项' : ''
    }
    if (children.length) {
      row.params = { nodeId: String(node.id), rootId: params.rootId || String(node.id) }
    } else if (params.rootId) {
      row.status = '查空档'
      row.params = {
        view: 'seminar', hallId: params.rootId, roomId: String(node.id),
        roomName: String(node.nameMerge || node.name)
      }
    }
    return row
  })
  return {
    title: selected ? String(selected.nameMerge || selected.name) : '图书馆研讨间',
    rows
  }
}

function minutes(value) {
  const s = String(value ?? '').trim()
  if (/^\d{1,4}$/.test(s) && Number(s) <= 1440) return Number(s)
  const match = /^(\d{1,2}):([0-5]\d)(?::00)?$/.exec(s)
  if (!match || Number(match[1]) > 23) return NaN
  return Number(match[1]) * 60 + Number(match[2])
}

function clock(t) {
  return String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
}

// 合并重叠或相邻的占用，裁掉过去的时间。这里给出连续空档，单次时长上限另列。
function freeRanges(info, day, now) {
  const start = minutes(info.startTime)
  const end = minutes(info.endTime)
  if (!(start < end) || !Array.isArray(info.list)) return null
  const blocks = info.list.map(item => [
    minutes(item.beginNum ?? item.startTime ?? item.start), minutes(item.endNum ?? item.endTime ?? item.end)
  ]).sort((a, b) => a[0] - b[0])
  const elapsed = Math.ceil((now - Date.parse(day + 'T00:00:00+08:00')) / 60000)
  let cursor = Math.max(start, elapsed)
  const ranges = []
  const minimum = Math.max(1, Number(info.minTime) || 1)
  for (const [from, to] of blocks) {
    if (!(from < to)) return null
    if (Math.min(from, end) - cursor >= minimum) ranges.push([cursor, Math.min(from, end)])
    cursor = Math.max(cursor, to)
  }
  if (end - cursor >= minimum) ranges.push([cursor, end])
  return ranges.map(([a, b]) => clock(a) + '—' + clock(b))
}

async function schedule(params, firstClient) {
  const data = await readPrivate('library', '/api/Seminar/v1seminar',
    { room: params.roomId, area: params.hallId }, firstClient)
  if (!Array.isArray(data.list)) throw new Error('图书馆未返回研讨间日历。')
  const now = Date.now()
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10)
  const rows = []
  for (const { date, info } of data.list) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('研讨间日期格式无法识别。')
    if (date < today) continue
    if (!info || info.startTime == null || info.startTime === '') {
      rows.push({ title: date, status: '未开放' })
      continue
    }
    const full = [1, '1', true].includes(info.Fully_Booked)
    const slots = full ? [] : freeRanges(info, date, now)
    const meta = []
    if (Number(info.minTime) > 0) meta.push('最短 ' + Number(info.minTime) + ' 分钟')
    if (Number(info.maxTime) > 0) meta.push('最长 ' + Number(info.maxTime) + ' 分钟')
    rows.push({
      title: date, meta: meta.join(' · '),
      status: full ? '已约满' : !slots ? '时段待确认' : slots.length ? slots.length + ' 段空闲' : '暂无空档',
      detail: slots ? slots.join('、') : ''
    })
  }
  return { title: params.roomName, section: '空闲时段', empty: '近期暂无开放日期', rows }
}

module.exports = { query, schedule }
