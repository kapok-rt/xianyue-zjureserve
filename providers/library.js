const { request } = require('../utils/read')

const HALLS = [
  { name: '主馆', campus: '紫金港', path: '/55986/list.htm' },
  { name: '基础馆', campus: '紫金港', path: '/56251/list.htm' },
  { name: '农医馆', campus: '紫金港', path: '/56255/list.htm' },
  { name: '古籍馆', campus: '紫金港', path: '/zjgxqgjg_56626/list.htm' },
  { name: '方闻馆', campus: '紫金港', path: '/zjdxtsgfwg_78772/list.htm' },
  { name: '玉泉分馆', campus: '玉泉', path: '/56252/list.htm' },
  { name: '西溪分馆', campus: '西溪', path: '/56253/list.htm' },
  { name: '华家池分馆', campus: '华家池', path: '/56254/list.htm' }
]

function plainText(value) {
  return value.replace(/<br\s*\/?\s*>|<\/p>/gi, ' ')
    .replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ').trim()
}

function openingRows(html, hall) {
  if (typeof html !== 'string') throw new Error(hall.name + '开放时间返回格式无法识别。')
  const tables = html.match(/<table\b[\s\S]*?<\/table>/gi) || []
  const table = tables.find(value => value.includes('星期一至星期五') && value.includes('星期六'))
  if (!table) throw new Error(hall.name + '开放时间表结构已更新，请查看图书馆官网。')
  const grid = []
  const spans = []
  const tableRows = table.match(/<tr\b[\s\S]*?<\/tr>/gi) || []
  tableRows.forEach(row => {
    const cells = []
    spans.forEach((span, index) => {
      if (span && span.remaining > 0) {
        cells[index] = span.text
        span.remaining--
      }
    })
    const matches = row.match(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi) || []
    let column = 0
    matches.forEach(cell => {
      while (cells[column] !== undefined) column++
      const colspan = cell.match(/\bcolspan=["']?(\d+)/i)
      const rowspan = cell.match(/\browspan=["']?(\d+)/i)
      const width = colspan ? Number(colspan[1]) : 1
      const height = rowspan ? Number(rowspan[1]) : 1
      const text = plainText(cell)
      for (let offset = 0; offset < width; offset++) {
        cells[column + offset] = text
        if (height > 1) spans[column + offset] = { text, remaining: height - 1 }
      }
      column += width
    })
    grid.push(cells)
  })
  const header = grid[0] || []
  const weekday = header.findIndex(value => value && value.includes('星期一'))
  const weekend = header.findIndex(value => value && value.includes('星期六'))
  if (weekday < 1 || weekend <= weekday) throw new Error(hall.name + '开放时间表头无法识别。')
  const joinTimes = cells => Array.from(new Set(cells.filter(Boolean))).join('；')
  return grid.slice(1).filter(cells => cells[0] && cells[weekday] && cells[weekend]).map(cells => ({
    title: cells[0],
    meta: hall.campus + ' · ' + hall.name,
    detail: '周一至周五：' + joinTimes(cells.slice(weekday, weekend)) + '\n周六、日：' + joinTimes(cells.slice(weekend)),
    status: '常规开放时间',
    tags: { campus: hall.campus, hall: hall.name }
  }))
}

async function seat(params = {}) {
  if (params.view === 'availability') return require('./seat-availability').query(params)
  if (params.hall) {
    const hall = HALLS.find(item => item.name === params.hall)
    if (!hall) throw new Error('请选择目录中的馆舍。')
    const html = await request({ url: 'https://libweb.zju.edu.cn' + hall.path, method: 'GET' })
    const rows = openingRows(html, hall)
    if (!rows.length) throw new Error('暂未读取到该馆开放时间，请下拉刷新或查看图书馆官网。')
    return {
      title: hall.name,
      note: '常规开放时间；节假日以馆方公告为准。',
      rows
    }
  }
  return {
    title: '图书馆座位',
    actions: [{ label: '查座位余量', params: { view: 'availability' } }],
    rows: HALLS.map(hall => ({
      title: hall.name,
      meta: hall.campus,
      status: '开放时间',
      tags: { campus: hall.campus },
      params: { hall: hall.name }
    })),
    filters: [
      { key: 'campus', label: '校区', options: Array.from(new Set(HALLS.map(hall => hall.campus)))
        .map(value => ({ label: value, value })) }
    ]
  }
}

async function room(params = {}, options = {}) {
  return require('./seminar').query(params, options)
}

module.exports = { seat, room }
