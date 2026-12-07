// app.js
App({
  onLaunch() {
    const logs = wx.getStorageSync('logs') || []
    logs.unshift(Date.now())
    wx.setStorageSync('logs', logs)
  },
  globalData: {
    userInfo: null,
    // 当前会话用户，真实实现由 wx.login + 服务端换取的会话票据决定
    session: { userId: 'u_demo', name: '张某', dorm: '蓝田 3 号楼' }
  }
})
