// pages/result/result.js —— P0-02 结果列表，六态渲染
const rules = require('../../utils/rules')
const mock = require('../../utils/mock')
const gateway = require('../../utils/gateway')

function clockRange(when) {
  return when.start + '-' + when.end
}

Page({
  data: {
    type: 'classroom_borrow',
    date: '',
    band: '',
    campus: 'zijingang',
    only: 0,
    dateLabel: '',
    bandLabel: '',
    typeLabel: '',
    summaryText: '',
    cards: [],
    loading: true
  },

  onLoad(query) {
    const type = query.type || 'classroom_borrow'
    const rule = mock.ruleOf(type) || {}
    this.setData({
      type: type,
      date: query.date || rules.fmtDate(new Date()),
      band: query.band || '',
      campus: query.campus || 'zijingang',
      only: Number(query.only || 0),
      typeLabel: rule.label || '资源'
    })
    wx.setNavigationBarTitle({ title: rule.label || '结果' })
    this.load()
  },

  load() {
    const that = this
    const d = this.data
    const res = gateway.listSlots({
      type: d.type,
      date: d.date,
      campus: d.campus,
      onlyAvailable: d.only === 1
    })
    const band = mock.BANDS[d.type].filter(function (b) {
      return b.key === d.band
    })[0]
    let list = res.list
    if (band) {
      const focused = list.filter(function (s) {
        return s.bandKey === band.key
      })
      if (focused.length) list = focused
    }
    const s = res.summary
    const summaryText = d.type === 'classroom_study'
      ? '空闲 ' + s.available + ' 间 · 已占 ' + s.full + ' 间 · 无需预约，先到先坐'
      : '可约 ' + s.available + ' · 需审批 ' + s.available_need_audit +
        ' · 已满 ' + s.full + ' · 未开放 ' + s.closed +
        (s.other ? ' · 其他 ' + s.other : '')
    this.setData({
      loading: false,
      dateLabel: d.date.slice(5).replace('-', '/') + ' ' + rules.weekdayText(d.date),
      bandLabel: band ? band.label : '全部时段',
      summaryText: summaryText,
      cards: list.map(function (slot) {
        return that.toCard(slot)
      })
    })
  },

  toCard(slot) {
    const rule = mock.ruleOf(slot.type) || {}
    const capacityText = slot.type === 'library_seat' ? slot.capacity + ' 座' : slot.capacity + ' 人'
    let hint = ''
    let primaryLabel = '立即预约'
    let primaryAct = 'detail'

    if (slot.state === 'available') {
      hint = slot.capability === 'A1' ? '无需预约，先到先坐' : '窗口已开 · 可站内直接预约'
      primaryLabel = slot.capability === 'A1' ? '看占用' : '立即预约'
    } else if (slot.state === 'available_need_audit') {
      hint = '需 ' + (slot.judge.audit || '审批单位') + ' 审批'
      primaryLabel = '提交申请'
    } else if (slot.state === 'booked_by_me') {
      hint = '你已约到这一段'
      primaryLabel = '查看订单'
      primaryAct = 'orders'
    } else if (slot.state === 'closed') {
      hint = slot.judge.openAt + ' 开放，还有 ' + slot.judge.daysLeft + ' 天'
      primaryLabel = '设提醒'
      primaryAct = 'remind'
    } else if (slot.state === 'full') {
      hint = '这一段已满 · ' + (rule.note || '')
      primaryLabel = '看其他时段'
      primaryAct = 'siblings'
    } else if (slot.state === 'held_by_other') {
      hint = '有人正在锁位，30 秒后可刷新'
      primaryLabel = '刷新'
      primaryAct = 'reload'
    } else if (slot.state === 'blocked') {
      hint = slot.judge.reason
      primaryLabel = '看规则'
      primaryAct = 'rule'
    } else {
      hint = '平台状态未知，可重试查询'
      primaryLabel = '重试'
      primaryAct = 'reload'
    }

    return {
      slotId: slot.slotId,
      resourceId: slot.resourceId,
      type: slot.type,
      bandKey: slot.bandKey,
      building: slot.building,
      room: slot.room,
      capability: slot.capability,
      state: slot.state,
      stateText: slot.labelText,
      stateColor: slot.labelColor,
      timeText: clockRange(slot.when),
      metaLine: capacityText + ' · 步行 ' + slot.walkMin + ' 分钟 · ' + slot.capability + ' 通道',
      stateHint: hint,
      primaryLabel: primaryLabel,
      primaryAct: primaryAct
    }
  },

  onCard(e) {
    const card = this.data.cards[Number(e.currentTarget.dataset.index)]
    if (card.primaryAct === 'detail') return this.goDetail(card)
    if (card.primaryAct === 'orders') return this.goOrders()
    this.showTip(card.stateHint)
  },

  onPrimary(e) {
    const card = this.data.cards[Number(e.currentTarget.dataset.index)]
    if (card.primaryAct === 'detail') return this.goDetail(card)
    if (card.primaryAct === 'orders') return this.goOrders()
    if (card.primaryAct === 'rule') return this.showRule(card)
    if (card.primaryAct === 'remind') return this.showTip('已订阅开放提醒：' + card.building + ' ' + card.room + ' 开放前 15 分钟提醒你')
    if (card.primaryAct === 'siblings') return this.showTip('同一天的其他时段在详情页可切换')
    if (card.primaryAct === 'reload') return this.load()
    this.showTip(card.stateHint)
  },

  onSecondary(e) {
    this.showRule(this.data.cards[Number(e.currentTarget.dataset.index)])
  },

  showRule(card) {
    const rule = mock.ruleOf(card.type) || {}
    const lines = []
    if (rule.openDaysAhead !== undefined) lines.push('窗口：提前 ' + rule.openDaysAhead + ' 天，释放时刻' + (rule.releaseTime === '待核验' ? '待核验' : ' ' + rule.releaseTime))
    if (rule.requiresAudit) lines.push('审批：' + rules.auditTextOf(rule))
    if (rule.cancelRule) lines.push('取消：' + rule.cancelRule)
    if (rule.penalty) lines.push('违约：' + rule.penalty)
    if (rule.note) lines.push('说明：' + rule.note)
    lines.push('口径来源《预约》渠道清单，2026-12-07 核对，以平台为准')
    wx.showModal({ title: rule.label + ' 规则', content: lines.join('\n'), showCancel: false })
  },

  showTip(text) {
    wx.showToast({ title: text, icon: 'none', duration: 2200 })
  },

  goDetail(card) {
    const url = '/pages/detail/detail?type=' + card.type +
      '&resourceId=' + card.resourceId +
      '&date=' + this.data.date +
      '&band=' + card.bandKey +
      '&campus=' + this.data.campus
    wx.navigateTo({ url: url })
  },

  goOrders() {
    wx.navigateTo({ url: '/pages/order/order' })
  }
})
