// pages/order/order.js —— P0-07 提交结果与订单详情 / P2-01 我的订单
const rules = require('../../utils/rules')
const gateway = require('../../utils/gateway')

const STATUS_UI = {
  confirmed: { text: '已约到', bar: 'ok' },
  pending_audit: { text: '待审核', bar: 'warn' },
  checked_in: { text: '已签到', bar: 'ok' },
  cancelled: { text: '已取消', bar: 'info' },
  failed: { text: '提交失败', bar: 'err' },
  auto_revoked: { text: '已自动释放', bar: 'err' },
  used: { text: '已使用', bar: 'info' },
  no_show: { text: '未到场', bar: 'err' }
}

function fmtTime(ts) {
  const d = new Date(ts)
  const pad = function (n) {
    return n < 10 ? '0' + n : '' + n
  }
  return (d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

Page({
  data: {
    orderId: '',
    fresh: false,
    order: null,
    list: [],
    isDetail: false,
    bannerText: '',
    bannerType: 'info',
    countdown: '',
    actions: []
  },

  onLoad(query) {
    if (query.orderId) {
      this.setData({ orderId: query.orderId, isDetail: true, fresh: query.fresh === '1' })
      wx.setNavigationBarTitle({ title: '预约结果' })
      this.refreshDetail()
    } else {
      this.setData({ isDetail: false })
      wx.setNavigationBarTitle({ title: '我的预约' })
      this.refreshList()
    }
  },

  onShow() {
    if (this.data.isDetail) this.refreshDetail()
    else this.refreshList()
  },

  refreshList() {
    const list = gateway.listOrders().map(function (o) {
      const ui = STATUS_UI[o.status] || { text: o.status, bar: 'info' }
      return {
        orderId: o.orderId,
        title: o.building + ' ' + o.room,
        sub: o.when.date + ' ' + o.when.start + '-' + o.when.end + ' · ' + o.typeLabel,
        statusText: ui.text,
        statusColor: ui.bar === 'ok' ? '#2E7D32' : ui.bar === 'warn' ? '#F9A825' : ui.bar === 'err' ? '#B3261E' : '#6B7280'
      }
    })
    this.setData({ list: list })
  },

  refreshDetail() {
    const order = gateway.getOrder(this.data.orderId)
    if (!order) {
      this.setData({ order: null, bannerText: '订单不存在或已被清除', bannerType: 'err' })
      return
    }
    const ui = STATUS_UI[order.status] || { text: order.status, bar: 'info' }
    let bannerText = ''
    if (order.status === 'confirmed') {
      bannerText = order.checkIn && order.checkIn.required
        ? '已约到。请在 ' + order.when.end + ' 前到馆签到，逾期座位释放。'
        : '已约到。按规则使用，取消需在允许窗口内操作。'
    } else if (order.status === 'pending_audit') {
      bannerText = '已提交，等 ' + order.audit.auditor + ' 审批。进度会在这里自动刷新。'
    } else if (order.status === 'checked_in') {
      bannerText = '已签到，暂离保留 30 分钟，超时座位释放。'
    } else if (order.status === 'cancelled') {
      bannerText = '已取消，槽位已释放。'
    } else if (order.status === 'auto_revoked') {
      bannerText = '审批未通过或已超时释放，可以重新提交。'
    } else if (order.status === 'no_show') {
      bannerText = '未签到，座位已释放，本次计入违约 1 次。'
    } else {
      bannerText = '当前状态：' + ui.text
    }

    const actions = []
    if (order.status === 'pending_audit') {
      actions.push({ key: 'pass', label: '模拟审核通过', primary: true })
      actions.push({ key: 'revoke', label: '模拟自动撤销' })
      actions.push({ key: 'cancel', label: '撤销申请' })
    } else if (order.status === 'confirmed') {
      if (order.checkIn && order.checkIn.required) {
        actions.push({ key: 'checkin', label: '到馆签到', primary: true })
      }
      actions.push({ key: 'cancel', label: '取消预约' })
    } else if (order.status === 'checked_in') {
      actions.push({ key: 'checkout', label: '签退', primary: true })
    } else if (order.status === 'cancelled' || order.status === 'auto_revoked') {
      actions.push({ key: 'rebook', label: '重新预约', primary: true })
    }

    const timeline = (order.timeline || []).slice().reverse().map(function (t, i) {
      return { idx: i, at: fmtTime(t.at), text: t.text }
    })

    this.setData({
      order: Object.assign({}, order, {
        timeText: order.when.date + ' ' + order.when.start + '-' + order.when.end,
        statusText: ui.text,
        statusColor: ui.bar === 'ok' ? '#2E7D32' : ui.bar === 'warn' ? '#F9A825' : ui.bar === 'err' ? '#B3261E' : '#6B7280',
        createdText: fmtTime(order.createdAt),
        depositText: order.fee ? order.fee.deposit + ' 元（离场核验后退回）' : '',
        checkInText: order.checkIn && order.checkIn.required
          ? order.checkIn.windowStart.split(' ')[1] + '-' + order.checkIn.windowEnd.split(' ')[1] + ' 到馆签到'
          : '无需签到',
        timeline: timeline
      }),
      bannerText: bannerText,
      bannerType: ui.bar,
      actions: actions
    })

    if (this.data.fresh) {
      wx.showToast({ title: '回执已写入', icon: 'success' })
      this.setData({ fresh: false })
    }
  },

  onAction(e) {
    const key = e.currentTarget.dataset.key
    const that = this
    if (key === 'cancel') return this.doCancel()
    if (key === 'checkin') return this.doCheckIn()
    if (key === 'checkout') return this.doCheckOut()
    if (key === 'pass') {
      gateway.simulateAudit(this.data.orderId, true)
      this.refreshDetail()
      return
    }
    if (key === 'revoke') {
      gateway.simulateAudit(this.data.orderId, false)
      this.refreshDetail()
      return
    }
    if (key === 'leave') {
      wx.showToast({ title: '离馆确认已提交', icon: 'none' })
      return
    }
    if (key === 'rebook') {
      const o = this.data.order
      wx.navigateTo({
        url: '/pages/detail/detail?type=' + o.type + '&resourceId=' + o.resourceId +
          '&date=' + o.when.date + '&band=' + o.bandKey + '&campus=zijingang'
      })
      return
    }
    wx.showToast({ title: '动作：' + key, icon: 'none' })
  },

  doCancel() {
    const that = this
    wx.showModal({
      title: '确认取消',
      content: '取消后果以规则为准：押金原路退回，座位类订单不计违约，教室借用建议同步告知审核单位。',
      success(res) {
        if (!res.confirm) return
        gateway.cancel(that.data.orderId).then(function (r) {
          if (r.ok) {
            wx.showToast({ title: '已取消', icon: 'success' })
            that.refreshDetail()
            return
          }
          wx.showToast({ title: r.message, icon: 'none', duration: 2400 })
        })
      }
    })
  },

  doCheckIn() {
    const that = this
    gateway.checkIn(this.data.orderId).then(function (r) {
      if (r.ok) {
        wx.showToast({ title: '签到成功', icon: 'success' })
        that.refreshDetail()
        return
      }
      wx.showToast({ title: r.message || '签到失败', icon: 'none' })
    })
  },

  doCheckOut() {
    const that = this
    gateway.checkOut(this.data.orderId).then(function (r) {
      if (r.ok) {
        wx.showToast({ title: '已签退', icon: 'success' })
        that.refreshDetail()
        return
      }
      wx.showToast({ title: r.message || '签退失败', icon: 'none' })
    })
  },

  goOrder(e) {
    wx.navigateTo({ url: '/pages/order/order?orderId=' + e.currentTarget.dataset.id })
  },

  goHome() {
    wx.reLaunch({ url: '/pages/index/index' })
  }
})
