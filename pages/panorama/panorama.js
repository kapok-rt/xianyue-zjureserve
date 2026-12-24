const { panorama } = require('../../providers/classroom')
const createSphere = require('./sphere')

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value))
}

// 由微信画布直接加载签名附件，保留原始 URL，避免写入用户文件目录。
function loadImage(canvas, url) {
  return new Promise((resolve, reject) => {
    const image = canvas.createImage()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('image'))
    image.src = url
  })
}

function gesture(touches) {
  const [a, b] = touches
  if (!a) return null
  if (!b) return { x: a.clientX, y: a.clientY, span: 0 }
  return {
    x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2,
    span: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }
}

Page({
  data: { ready: false, error: '', motion: false },

  onLoad() {
    this.getOpenerEventChannel().once('select', ({ roomId, name }) => {
      this.roomId = roomId
      wx.setNavigationBarTitle({ title: name + ' · 全景' })
      this.load()
    })
  },

  onReady() {
    this.measure()
  },

  onResize() {
    this.measure()
  },

  measure() {
    this.createSelectorQuery().select('#sphere').fields({ node: true, size: true }).exec(([box]) => {
      if (this.closed) return
      if (!box || !box.node || !box.height) {
        this.setData({ error: '无法创建全景画布。' })
        return
      }
      this.canvas = box.node
      const ratio = Math.min(wx.getWindowInfo().pixelRatio, 2)
      this.height = box.height
      this.canvas.width = Math.round(box.width * ratio)
      this.canvas.height = Math.round(box.height * ratio)
      if (this.sphere) this.render()
      else this.load()
    })
  },

  async load() {
    if (this.loading || this.sphere || !this.roomId) return
    if (!this.canvas) {
      if (this.data.error) this.measure()
      return
    }
    this.loading = true
    this.setData({ error: '' })
    let error = '全景图加载失败，请重新加载。'
    try {
      const url = await panorama(this.roomId)
      if (this.closed) return
      if (!url) {
        this.setData({ error: '该教室暂无可用的全景图。' })
        return
      }
      const image = await loadImage(this.canvas, url)
      if (this.closed) return
      if (Math.abs(image.width / image.height - 2) > 0.1) {
        this.setData({ error: '该教室的图片不支持 360° 浏览。' })
        return
      }
      error = '当前设备无法显示全景图。'
      this.sphere = createSphere(this.canvas, image)
      this.reset()
      this.setData({ ready: true })
    } catch (err) {
      if (this.closed) return
      if (['AUTH', 'TLS', 'NETWORK', 'DOMAIN'].includes(err.code)) error = err.message
      this.setData({ error })
    } finally {
      this.loading = false
    }
  },

  reset() {
    this.yaw = Math.PI
    this.pitch = -0.1
    this.fov = Math.PI / 2
    this.render()
  },

  render() {
    if (!this.sphere || this.frame != null) return
    this.frame = this.canvas.requestAnimationFrame(() => {
      this.frame = null
      this.yaw %= 2 * Math.PI
      this.pitch = clamp(this.pitch, -Math.PI / 2, Math.PI / 2)
      this.sphere.draw(this.yaw, this.pitch, this.fov)
    })
  },

  touch(event) {
    this.previous = gesture(event.touches)
  },

  move(event) {
    const last = this.previous
    this.touch(event)
    const next = this.previous
    if (!last || !next || !this.sphere) return
    const sensitivity = 2 * Math.tan(this.fov / 2) / this.height
    this.yaw -= (next.x - last.x) * sensitivity
    this.pitch += (next.y - last.y) * sensitivity
    if (next.span && last.span) {
      this.fov = clamp(this.fov * last.span / next.span, 0.55, 1.95)
    }
    this.render()
  },

  toggleMotion() {
    if (this.gyro) return this.stopMotion()
    let last
    const gyro = ({ x, y }) => {
      const now = Date.now()
      const dt = Math.min((now - last) / 1000, 0.1)
      last = now
      if (!dt || this.previous || Math.abs(x) + Math.abs(y) < 0.02) return
      this.yaw -= y * dt
      this.pitch += x * dt
      this.render()
    }
    this.gyro = gyro
    wx.startGyroscope({
      interval: 'game',
      success: () => {
        if (this.gyro !== gyro) return
        wx.onGyroscopeChange(gyro)
        this.setData({ motion: true })
      },
      fail: () => {
        if (this.gyro !== gyro) return
        this.gyro = null
        wx.showToast({ title: '体感不可用，可拖动查看', icon: 'none' })
      }
    })
  },

  stopMotion() {
    if (!this.gyro) return
    wx.offGyroscopeChange(this.gyro)
    wx.stopGyroscope()
    this.gyro = null
    if (!this.closed) this.setData({ motion: false })
  },

  onShow() {
    this.render()
  },

  onHide() {
    this.previous = null
    this.stopMotion()
  },

  onUnload() {
    this.closed = true
    this.stopMotion()
    if (this.frame != null) this.canvas.cancelAnimationFrame(this.frame)
    if (this.sphere) this.sphere.destroy()
  }
})
