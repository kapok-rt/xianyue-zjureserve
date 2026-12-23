const library = require('./library')
const libraryUrl = 'https://booking.lib.zju.edu.cn/h5/'

module.exports = [
  { id: 'classroom', name: '公共教室', summary: '自习教室 · 时段借用查询',
    query: require('./classroom').query, url: 'https://jxzygl.zju.edu.cn/zypt/' },
  { id: 'seat', name: '图书馆座位', summary: '座位余量 · 开放时间',
    query: library.seat, url: libraryUrl },
  { id: 'room', name: '图书馆研讨间', summary: '房间 · 空闲时段',
    query: library.room, url: libraryUrl },
  { id: 'sports', name: '体育场馆', summary: '校区 · 场馆类型',
    query: require('./sports').query, url: 'https://tyys.zju.edu.cn/redir.php?catalog_id=172638' },
  { id: 'bus', name: '校区班车', summary: '当前班次 · 本部余票',
    query: require('./bus').query, url: 'https://car.zju.edu.cn/pages/index/index' },
  { id: 'piano', name: '公共琴房', summary: '紫金港 · 玉泉',
    query: require('./piano').query, url: 'https://myarts.zju.edu.cn/view/APP_60DF05B95A5C448391B1/workbench/mobile-booking' },
  { id: 'kitchen', name: '毕至居', summary: '共享厨房 · iHome',
    webPage: 'https://yun.chinasinew.com/mob/bzj/bzjindex.html',
    officialAccount: '浙大学生公寓管理服务中心' }
]
