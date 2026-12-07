// pages/detail/detail.js —— P0-03 详情与规则卡 + P0-06 预约确认
const rules = require('../../utils/rules')
const mock = require('../../utils/mock')
const gateway = require('../../utils/gateway')

Page({
  data: {
    type: 'classroom_borrow',
    resourceId: '',
    date: '',
    band: '',
    campus: 'zijingang',
    slot: null,
    rule: null,
    siblings: [],
    agree: false,
    purpose: '',
    submitting: false,
    holdLeft: 0,
    notice: null,
    showAuth: false,
    isReadonly: false,
    needCheckIn: false,
    deposit: 0,
    minMembers: 0,
    canSubmit: false,
    submitLabel: '提交申请',
    auditText: '',
    freshness: ''
  },

  onLoad(query) {
    const type = query.type || 'classroom_borrow'
    const rule = mock.ruleOf(type) || {}
    this.setData({
      type: type,
      resourceId: query.resourceId,
      date: query.date,
      band: query.band,
      campus: query.campus || 'zijingang',
      rule: rule,
      auditText: rules.auditTextOf(rule),
      isReadonly: !!rule.readonly,
      needCheckIn: !!rule.requiresCheckIn,
      deposit: rule.deposit || 0,
      minMembers: rule.minMembers || 0
    })
    wx.setNavigationBarTitle({ title: rule.label || '资源详情' })
    this.loadSlot()
  },

  onUnload() {
    this.clearHoldTimer()
  },

  clearHoldTimer() {
    if (this.holdTimer) {
      clearInterval(this.holdTimer)
      this.holdTimer = null
    }
  },

  loadSlot() {
    const d = this.data
    const slot = gateway.getSlot({
      type: d.type,
      resourceId: d.resourceId,
      date: d.date,
      bandKey: d.band
    })
    if (!slot) {
      wx.showToast({ title: '槽位不存在', icon: 'none' })
      return
    }
    const all = gateway.listSlots({ type: d.type, date: d.date, campus: d.campus })
    const siblings = all.list.filter(function (s) {
      return s.resourceId === d.resourceId
    }).map(function (s) {
      return {
        bandKey: s.bandKey,
        label: s.bandLabel,
        stateText: s.labelText,
        stateColor: s.labelColor,
        active: s.bandKey === d.band,
        usable: s.state === 'available' || s.state === 'available_need_audit'
      }
    })
    const canSubmit = !d.isReadonly && (slot.state === 'available' || slot.state === 'available_need_audit')
    this.setData({
      slot: slot,
      siblings: siblings,
      canSubmit: canSubmit,
      submitLabel: slot.state === 'available_need_audit' ? '提交申请' : '立即预约',
      freshness: '数据抓取于刚刚，以平台为准 · 通道 ' + slot.capability,
      notice: null,
      showAuth: false
    })
  },

  onSwitchBand(e) {
    this.setData({ band: e.currentTarget.dataset.band, agree: false })
    this.loadSlot()
  },

  onAgree() {
    this.setData({ agree: !this.data.agree })
  },

  onPurpose(e) {
    this.setData({ purpose: e.detail.value })
  },

  onBreakBinding() {
    const that = this
    wx.showModal({
      title: '解绑该渠道授权',
      content: '解绑后只能查看和设提醒，预约需重新授权。演示中可用它触发 AUTH_EXPIRED 分支。',
      success(res) {
        if (!res.confirm) return
        gateway.setBinding(that.data.slot.providerId, false)
        that.setData({ notice: { type: 'warn', text: '已解绑。点提交会返回 AUTH_EXPIRED，用于验证授权失效分支。' } })
      }
    })
  },

  onReAuth() {
    gateway.setBinding(this.data.slot.providerId, true)
    this.setData({ notice: { type: 'ok', text: '已重新绑定，表单内容保留，可以原地重提。' }, showAuth: false })
  },

  onSubmit() {
    const that = this
    const d = this.data
    if (!d.slot || d.submitting) return

    if (d.slot.capability === 'A0') {
      this.setData({
        notice: { type: 'warn', text: '该园区暂不支持站内预约，已降到跳转兜底：复制房间名到园区平台提交，回来后可自报结果。' }
      })
      return
    }
    if (d.isReadonly) return
    if (!d.canSubmit) {
      this.setData({ notice: { type: 'warn', text: '这个时段当前不可提交，' + d.slot.stateText } })
      return
    }
    if (!d.agree) {
      this.setData({ notice: { type: 'warn', text: '先勾选规则同意，才能提交。' } })
      return
    }

    this.setData({ submitting: true, notice: { type: 'info', text: '正在向渠道锁位…' } })
    const key = gateway.idempotencyKey(d.slot.slotId)
    const form = { purpose: d.purpose, applicant: gateway.USER.name }

    gateway.hold({ slotId: d.slot.slotId, provider: d.slot.providerId, idempotencyKey: key })
      .then(function (hr) {
        if (!hr.ok) return { stage: 'hold', res: hr }
        that.startHoldTimer(hr.expireAt)
        that.setData({ notice: { type: 'info', text: '锁位成功，正在提交，' + that.data.holdLeft + ' 秒内有效…' } })
        return gateway.submit({
          holdId: hr.holdId,
          slot: that.data.slot,
          form: form,
          idempotencyKey: key
        }).then(function (sr) {
          return { stage: 'submit', res: sr }
        })
      })
      .then(function (out) {
        that.clearHoldTimer()
        that.setData({ submitting: false })
        that.handleResult(out.stage, out.res)
      })
      .catch(function () {
        that.clearHoldTimer()
        that.setData({
          submitting: false,
          notice: { type: 'err', text: '平台没响应，可稍后重试，表单内容已保留。' }
        })
      })
  },

  startHoldTimer(expireAt) {
    const that = this
    this.clearHoldTimer()
    this.setData({ holdLeft: Math.max(0, Math.round((expireAt - Date.now()) / 1000)) })
    this.holdTimer = setInterval(function () {
      const left = Math.max(0, Math.round((expireAt - Date.now()) / 1000))
      that.setData({ holdLeft: left })
      if (left <= 0) that.clearHoldTimer()
    }, 1000)
  },

  handleResult(stage, res) {
    if (res && res.ok) {
      wx.navigateTo({
        url: '/pages/order/order?orderId=' + res.orderId + '&fresh=1'
      })
      return
    }
    const code = res ? res.code : 'PLATFORM_ERROR'
    if (code === 'SLOT_TAKEN') {
      this.setData({
        notice: { type: 'warn', text: '这个时段刚好被约走了，下面这几段还空着，点一下换槽。' },
        canSubmit: false
      })
      this.loadSlot()
      return
    }
    if (code === 'AUTH_EXPIRED') {
      this.setData({
        notice: { type: 'warn', text: '授权过期，重新绑定后可以原地重提，表单不用重填。' },
        showAuth: true
      })
      return
    }
    if (code === 'HOLD_EXPIRED') {
      this.setData({ notice: { type: 'warn', text: '锁位已超时，再点一次提交即可。' } })
      return
    }
    if (code === 'UNSUPPORTED') {
      this.setData({ notice: { type: 'warn', text: '该园区暂不支持站内预约，走跳转兜底。' } })
      return
    }
    this.setData({
      notice: { type: 'err', text: (res && res.message) || '提交失败，稍后再试。' }
    })
  },

  onTipSignIn() {
    wx.showToast({ title: '预约后在订单页到点签到，逾期座位释放', icon: 'none', duration: 2400 })
  },

  onPromote() {
    this.setData({ notice: { type: 'info', text: '已生成成员邀请，3 人全部确认后提交；演示中视为已确认。' } })
  }
})
