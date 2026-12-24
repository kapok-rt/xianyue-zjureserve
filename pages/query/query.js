const services = require('../../providers/index')
const session = require('../../utils/session')
const login = require('../../utils/login')

Page({
  data: {
    loading: true, error: '', code: '', section: '', note: '', empty: '',
    keyword: '', rows: [], actions: [], filters: [], count: 0, searchable: false
  },

  onLoad({ id, child, view }) {
    this.service = services.find(service => service.id === id)
    if (!this.service) {
      this.setData({ loading: false, code: 'INVALID', error: '该查询入口不存在，请返回首页。' })
      return
    }
    wx.setNavigationBarTitle({ title: this.service.name })
    if (this.service.webPage) {
      this.openWebPage()
      return
    }
    if (child) this.getOpenerEventChannel().once('select', params => this.select(params))
    else this.select(id === 'bus' && view === 'booking' ? { view } : {})
  },

  select(params) {
    const id = this.service.id
    this.params = params
    if (id === 'seat' && params.view === 'availability' && params.hallId) this.platform = 'library'
    if (id === 'room' && params.view === 'seminar' && params.roomId) this.platform = 'library'
    if (id === 'bus' && params.view === 'booking') this.platform = 'bus'
    if (id === 'piano' && params.view === 'availability') this.platform = 'piano'
    if (id === 'classroom' && params.view === 'terms') this.platform = 'classroom'
    this.target = id === 'seat' ? params.day + ' · ' + params.hallName :
      params.roomName || ({ bus: '本部班车余票', classroom: '教室借用', piano: '公共琴房' })[id]
    if (this.platform) {
      this.unsubscribe = session.subscribe(platform => {
        if (this.platform !== platform) return
        this.expired = true
        this.items = this.visible = this.actions = []
        this.setData({
          loading: !!this.pending, code: 'EXPIRED', loginAvailable: false, error: '会话已结束，请刷新查询。',
          rows: [], actions: [], filters: [], count: 0, keyword: '', note: '', section: ''
        })
      })
    }
    this.load()
  },

  onShow() {
    if (this.platform) session.signedIn(this.platform)
    if (this.expired && !this.opening && !this.pending) this.load(true)
  },

  onUnload() {
    if (this.unsubscribe) this.unsubscribe()
    this.closed = true
  },

  async load(refresh = false) {
    if (!this.params || this.pending) return
    this.pending = true
    this.setData({ loading: true, error: '', code: '', loginAvailable: false })
    try {
      const result = await this.service.query(this.params, { refresh })
      if (this.closed || !this.params) return
      this.showResult(result)
    } catch (err) {
      if (this.closed || !this.params) return
      const loginAvailable = !!this.platform && err.code === 'AUTH'
      let loginError = ''
      if (loginAvailable) {
        this.expired = false
        try {
          const result = await login.restore(this.platform, this.params, () => this.closed)
          if (this.closed) return
          if (result) {
            this.showResult(result)
            return
          }
        } catch (failure) {
          if (this.closed) return
          if (['DOMAIN', 'TLS', 'NETWORK'].includes(failure.code)) {
            this.setData({ code: failure.code, error: failure.message, loginAvailable: false })
            return
          }
          loginError = failure.message || '自动登录失败，请重新登录。'
        }
      }
      this.setData({
        loginAvailable,
        loginTitle: '登录后查询',
        code: err.code || 'QUERY',
        error: loginAvailable ? loginError || this.target :
          err.message && /[\u4e00-\u9fa5]/.test(err.message) ? err.message : '未能读取该项数据，请稍后再试。'
      })
      if (loginAvailable && !loginError && !refresh) this.signIn()
    } finally {
      this.pending = false
      if (!this.closed) this.setData({ loading: false })
    }
  },

  signIn() {
    if (!this.data.loginAvailable || this.opening) return
    this.opening = true
    wx.navigateTo({
      url: '/pages/account/account',
      events: { authenticated: result => { if (!this.closed) this.showResult(result) } },
      success: ({ eventChannel }) => eventChannel.emit('selection', { ...this.params, platform: this.platform, target: this.target }),
      complete: () => { this.opening = false }
    })
  },

  showResult(result) {
    this.expired = false
    wx.setNavigationBarTitle({ title: result.title })
    this.items = result.rows
    this.actions = result.actions || []
    const filters = Array.from(result.filters || [], filter => {
      const options = [{ label: '全部' }, ...filter.options]
      const last = this.data.filters.find(current => current.key === filter.key)
      const index = last ? options.findIndex(o => o.value === last.options[last.index].value) : 0
      return { ...filter, options, index: Math.max(0, index) }
    })
    this.setData({
      code: '', error: '', loginAvailable: false,
      section: result.section || '', note: result.note || '', empty: result.empty || '暂无记录',
      timeRange: result.timeRange || null,
      // 调试器跨运行环境传来的数组需先转为页面本地数组，视图层才能读取 length。
      actions: Array.from(this.actions, action => action.label), filters,
      paged: this.platform === 'classroom' && this.actions.length > 0,
      searchable: this.items.length > 5 || !!this.data.keyword
    })
    this.applyFilters()
  },

  async onPullDownRefresh() {
    try { await this.load(true) } finally { wx.stopPullDownRefresh() }
  },

  retry() { this.load(true) },

  applyFilters() {
    const search = this.data.keyword.trim().toLowerCase()
    this.visible = this.items.filter(row => {
      if (!this.data.filters.every(f => !f.index || (row.tags && row.tags[f.key] === f.options[f.index].value))) return false
      return !search || [row.title, row.meta, row.detail, row.status].join(' ').toLowerCase().includes(search)
    })
    this.setData({ rows: this.visible.map(({ title, meta, status, detail, params }, index) =>
      ({ title, meta: meta || '', status: status || '', detail: detail || '', more: !!params, index })
    ), count: this.visible.length })
  },

  search(event) {
    this.setData({ keyword: event.detail.value })
    this.applyFilters()
  },

  changeFilter(event) {
    const key = 'filters[' + event.currentTarget.dataset.index + '].index'
    this.setData({ [key]: Number(event.detail.value) })
    this.applyFilters()
  },

  changeTime(event) {
    const key = event.currentTarget.dataset.field
    this.setData({ ['timeRange.' + key]: event.detail.value })
  },

  open(event) {
    const { action, index } = event.currentTarget.dataset
    let params
    if (this.data.timeRange) {
      const { day, from, to } = this.data.timeRange
      if (from >= to || Date.parse(day + 'T' + from + ':00+08:00') <= Date.now()) {
        wx.showToast({ title: '请选择有效的未来时段', icon: 'none' })
        return
      }
      params = { ...this.params, slot: { day, from, to } }
    } else {
      const target = (action ? this.actions : this.visible)[index]
      if (!target || !target.params) return
      params = target.params
      if (action && this.platform === 'classroom') {
        this.params = params
        this.setData({ keyword: '' })
        this.load()
        return
      }
    }
    const panorama = this.service.id === 'classroom' && params.view === 'panorama'
    wx.navigateTo({
      url: panorama ? '/pages/panorama/panorama' : '/pages/query/query?id=' + this.service.id + '&child=1',
      success: ({ eventChannel }) => eventChannel.emit('select', params),
      fail: () => wx.showToast({ title: '请先返回上一级再选择', icon: 'none' })
    })
  },

  async openWebPage() {
    const pages = getCurrentPages()
    const fromHome = pages.length === 2 && pages[0].route === 'pages/home/home'
    const openKitchen = getApp().openKitchen
    if (fromHome && this.service.id === 'kitchen' && openKitchen) {
      try {
        await openKitchen()
        if (!this.closed) wx.navigateBack()
        return
      } catch {
        // 电脑未能启动浏览器时，继续使用微信网页入口。
      }
    }
    if (!this.closed) this.setData({ webPage: this.service.webPage, loading: false })
  },

  webPageFailed() {
    this.setData({ webPage: '', officialAccount: this.service.officialAccount })
  },

  copyAccount() {
    wx.setClipboardData({ data: this.service.officialAccount })
  },

  copyLink() {
    if (this.service.webPage) return wx.setClipboardData({ data: this.service.webPage })
    let url = this.service.url
    if (this.service.id === 'bus' && this.params) {
      if (this.params.view === 'current') url = 'https://bccx.zju.edu.cn/schoolbus_wx/#/'
      if (this.params.view === 'international') {
        url = 'https://bus.intl.zju.edu.cn/userpc/pages/login/login?source=wxgzh&path=index%20'
      }
    }
    wx.setClipboardData({ data: url })
  }
})
