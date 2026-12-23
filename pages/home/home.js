const services = require('../../providers/index')
const session = require('../../utils/session')
const login = require('../../utils/login')

Page({
  data: {
    services: services.map(({ id, name, summary }) => ({ id, name, summary }))
  },
  onShow() {
    this.setData({
      signedIn: ['library', 'bus', 'piano', 'classroom'].some(session.signedIn),
      saved: login.remembered()
    })
  },
  async forget() {
    try {
      await login.forget()
      this.onShow()
    } catch {
      wx.showToast({ title: '未能清除本机账号', icon: 'none' })
    }
  }
})
