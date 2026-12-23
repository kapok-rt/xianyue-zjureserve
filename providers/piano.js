// 体艺部 2026-09-14 公告；2026-12-01 调查核对。目录不代表当前空档。
const CAMPUSES = [
  {
    name: '紫金港', building: '西三教学楼B座',
    rooms: ['210-1', '210-2', '212-1', '212-2', '212-3', '212-4', '212-5', '212-6', '214'],
    entry: '本人预约二维码或门禁码'
  },
  {
    name: '玉泉', building: '永谦活动中心',
    rooms: ['B109', 'B110', 'B111', 'B112', 'B113', 'B114', 'B115', 'B116', 'B117', 'B118', 'B119', 'B120', 'B121', 'B122'],
    entry: '本人脸部识别或实体校园卡'
  }
]

async function query(params = {}) {
  if (params.view === 'availability') return require('./piano-availability').query(params)
  const rows = []
  CAMPUSES.forEach(campus => {
    campus.rooms.forEach(room => {
      rows.push({
        title: room,
        meta: campus.name + ' · ' + campus.building,
        detail: '入场：' + campus.entry,
        tags: { campus: campus.name }
      })
    })
  })
  return {
    title: '公共琴房目录',
    note: '公开目录核对日期：2026-12-01',
    rows,
    filters: [{
      key: 'campus', label: '校区',
      options: CAMPUSES.map(campus => ({ label: campus.name, value: campus.name }))
    }],
    actions: [{ label: '查琴房空档', params: { view: 'availability' } }]
  }
}

module.exports = { query }
