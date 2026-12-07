// app.js
App({
  onLaunch() {
    const logs = wx.getStorageSync('logs') || []
    logs.unshift(Date.now())
    wx.setStorageSync('logs', logs)
  },
  globalData: {
    userInfo: null,
    // 本地演示用户
    session: { userId: 'u_demo', name: '张某', dorm: '蓝田 3 号楼' }
  }
})
