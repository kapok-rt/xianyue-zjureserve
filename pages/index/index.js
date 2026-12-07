// pages/index/index.js —— P0-01 意图输入
const rules = require('../../utils/rules')
const mock = require('../../utils/mock')
const gateway = require('../../utils/gateway')

const MAIN_TYPES = [
  { key: 'classroom', label: '教室' },
  { key: 'library', label: '图书馆' },
  { key: 'bijiju', label: '毕至居' }
]

const SUB_OPTIONS = {
  classroom: [
    { key: 'classroom_borrow', label: '借用办活动', desc: '提前 7 天，需开课学院审核' },
    { key: 'classroom_study', label: '找空教室自习', desc: '无需预约，先到先坐' }
  ],
  library: [
    { key: 'library_seat', label: '自习座位', desc: '到馆签到，逾期座位释放' },
    { key: 'library_room', label: '研讨间', desc: '3 人以上，成员需确认' }
  ],
  bijiju: [
    { key: 'bijiju', label: '毕至居空间', desc: '园区共享厨房与活动室，需押金' }
  ]
}

Page({
  data: {
    mainTypes: MAIN_TYPES,
    mainType: 'classroom',
    subOptions: SUB_OPTIONS.classroom,
    subIndex: 0,
    currentSub: SUB_OPTIONS.classroom[0],
    campus: 'zijingang',
    campusLabel: '紫金港',
    dates: [],
    dateIndex: 0,
    bands: [],
    bandIndex: 1,
    onlyAvailable: false,
    orderCount: 0
  },

  onLoad() {
    this.buildDates()
    this.applyType('classroom', 0)
  },

  onShow() {
    this.setData({ orderCount: gateway.listOrders().length })
  },

  buildDates() {
    const today = rules.fmtDate(new Date())
    const dates = []
    for (let i = 0; i < 10; i++) {
      const d = rules.addDays(today, i)
      dates.push({
        date: d,
        label: (i === 0 ? '今天 ' : '') + d.slice(5).replace('-', '/') + ' ' + rules.weekdayText(d)
      })
    }
    this.setData({ dates: dates })
  },

  applyType(mainType, subIndex) {
    const options = SUB_OPTIONS[mainType]
    const sub = options[subIndex] || options[0]
    const bands = mock.BANDS[sub.key] || mock.BANDS.classroom_borrow
    this.setData({
      mainType: mainType,
      subOptions: options,
      subIndex: subIndex,
      currentSub: sub,
      bands: bands,
      bandIndex: Math.min(1, bands.length - 1)
    })
  },

  onPickMain(e) {
    const key = e.currentTarget.dataset.key
    this.applyType(key, 0)
  },

  onPickSub(e) {
    const index = Number(e.currentTarget.dataset.index)
    this.applyType(this.data.mainType, index)
  },

  onPickCampus() {
    const that = this
    wx.showActionSheet({
      itemList: ['紫金港', '玉泉', '海宁国际校区'],
      success(res) {
        const map = [
          { campus: 'zijingang', label: '紫金港' },
          { campus: 'yuquan', label: '玉泉' },
          { campus: 'haining', label: '海宁国际校区' }
        ]
        that.setData({ campus: map[res.tapIndex].campus, campusLabel: map[res.tapIndex].label })
      }
    })
  },

  onPickDate(e) {
    this.setData({ dateIndex: Number(e.currentTarget.dataset.index) })
  },

  onPickBand(e) {
    this.setData({ bandIndex: Number(e.currentTarget.dataset.index) })
  },

  onToggleOnly(e) {
    this.setData({ onlyAvailable: e.detail.value })
  },

  onSearch() {
    const sub = this.data.currentSub
    const date = this.data.dates[this.data.dateIndex].date
    const band = this.data.bands[this.data.bandIndex]
    const url = '/pages/result/result?type=' + sub.key +
      '&date=' + date +
      '&band=' + band.key +
      '&campus=' + this.data.campus +
      '&only=' + (this.data.onlyAvailable ? 1 : 0)
    wx.navigateTo({ url: url })
  },

  goOrders() {
    wx.navigateTo({ url: '/pages/order/order' })
  }
})
