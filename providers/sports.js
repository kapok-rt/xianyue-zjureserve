const { request } = require('../utils/read')
const decodeGb2312 = require('../utils/gb2312')

const SOURCE = 'https://tyys.zju.edu.cn/redir.php?catalog_id=172636'

function plainText(html) {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()
}

async function query() {
  // 只读取体育场馆介绍，场地开放与场次余量由预约系统提供。
  // 先取原始字节，避免 wx.request 按 UTF-8 把场馆名和【分类】解成乱码。
  const bytes = await request({ url: SOURCE, responseType: 'arraybuffer' })
  const html = decodeGb2312(bytes)
  const start = html.indexOf('cg-customize-content article-content')
  const end = html.indexOf('<div class="footer">', start)
  if (start < 0 || end < 0) throw new Error('体育场馆介绍页面结构已更新，请查看体艺部官方说明。')
  const paragraphs = html.slice(start, end).match(/<p\b[^>]*>[\s\S]*?<\/p>/gi) || []
  const rows = []
  let section = ''
  let region = ''
  paragraphs.forEach(paragraph => {
    let text = plainText(paragraph)
    if (!text) return
    if (/^[123][.．]/.test(text)) {
      region = text.includes('国际海宁') ? '海宁' : text.includes('舟山') ? '舟山' : ''
      section = region ? '综合场馆' : ''
      return
    }
    const heading = text.match(/^【([^】]+)】/)
    if (heading) {
      section = heading[1]
      text = text.slice(heading[0].length).trim()
    }
    if (!section || !text) return
    const previous = rows[rows.length - 1]
    if (!heading && previous && previous.tags.category === section && /^(占地面积|馆内包含)/.test(text)) {
      previous.detail += '\n' + text
      return
    }
    const campuses = ['紫金港', '玉泉', '西溪', '华家池', '之江'].filter(name => text.includes(name))
    const campus = region || (campuses.length === 1 ? campuses[0] : campuses.length > 1 ? '多校区' : '未单列校区')
    const title = heading ? section : text.split(/[，,。；：]|建成于|建于/)[0]
    rows.push({
      title,
      meta: title === section ? campus : campus + ' · ' + section,
      detail: text,
      tags: { campus, category: section }
    })
  })
  if (!rows.length) throw new Error('暂未读取到体育场馆介绍，请查看体艺部官方说明。')
  const options = key => Array.from(new Set(rows.map(row => row.tags[key])))
    .map(value => ({ label: value, value }))
  return {
    title: '体育场馆',
    note: '开放时段与预约余量请在浙大体艺官方应用确认。',
    rows,
    filters: [
      { key: 'campus', label: '校区', options: options('campus') },
      { key: 'category', label: '场馆类型', options: options('category') }
    ]
  }
}

module.exports = { query }
