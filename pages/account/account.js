const login = require('../../utils/login')

Page({
  data: { checking: true, busy: false, error: '', blocked: '', saved: false, canRemember: false },

  onLoad() {
    this.channel = this.getOpenerEventChannel()
    this.channel.once('selection', params => {
      this.params = params
      this.platform = params.platform
      wx.setNavigationBarTitle({ title: '浙大统一身份认证' })
      this.setData({ target: params.target })
      this.prepare()
    })
  },

  async prepare() {
    this.setData({ checking: true, blocked: '' })
    try {
      await login.checkRuntime()
      if (!this.closed) this.setData({ saved: login.remembered(), canRemember: login.canRemember() })
    } catch (err) {
      if (!this.closed) this.setData({ blocked: err.message })
    } finally {
      if (!this.closed) this.setData({ checking: false })
    }
  },

  onUnload() { this.closed = true },

  async forget() {
    if (this.data.busy) return
    try {
      await login.forget()
      this.setData({ saved: false, error: '' })
    } catch {
      this.setData({ error: '未能清除本机账号，请重试。' })
    }
  },

  async submit(event) {
    if (this.data.checking || this.data.busy || this.data.blocked || !this.params) return
    const input = this.data.saved ? { saved: true } : event.detail.value
    this.setData({ busy: true, error: '' })
    try {
      const result = await login.authenticate(this.platform, input, this.params, () => this.closed)
      if (!result || this.closed) return
      this.channel.emit('authenticated', result)
      wx.navigateBack()
    } catch (err) {
      if (this.closed) return
      this.setData({ busy: false, error: err.message || '登录失败，请稍后再试。' })
    }
  }
})
