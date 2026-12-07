// utils/gateway.js —— 统一预约网关（本地 mock 实现）
// 真实实现只需替换 listSlots / hold / submit / getOrder / cancel / getBinding 的内部请求，
// 页面层与状态机不变。凭证必须在服务端，前端只持有本站会话票据。

const mock = require('./mock')
const rules = require('./rules')

const KEY_ORDERS = 'xy_orders_v2'
const KEY_BINDINGS = 'xy_bindings_v2'
const KEY_HOLDS = 'xy_holds_v2'
const HOLD_TTL = 120000

const USER = { id: 'u_demo', name: '张某', dorm: '蓝田 3 号楼' }

function read(key, fallback) {
  const v = wx.getStorageSync(key)
  return v && typeof v === 'object' ? v : fallback
}

function write(key, val) {
  wx.setStorageSync(key, val)
}

function loadOrders() {
  return read(KEY_ORDERS, {})
}

function saveOrders(obj) {
  write(KEY_ORDERS, obj)
}

function activeSlotIds() {
  const all = loadOrders()
  const out = []
  Object.keys(all).forEach(function (k) {
    const o = all[k]
    if (o.status === 'confirmed' || o.status === 'pending_audit') out.push(o.slotId)
  })
  return out
}

function loadBindings() {
  return read(KEY_BINDINGS, { classroom: true, library: true, bijiju: true })
}

function loadHolds() {
  return read(KEY_HOLDS, {})
}

function idempotencyKey(slotId) {
  return [USER.id, slotId, Math.floor(Date.now() / HOLD_TTL)].join('|')
}

function delay(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms)
  })
}

// 确定性失败注入，便于演示竞态分支
function shouldFail(slotId) {
  let h = 7
  for (let i = 0; i < slotId.length; i++) h = (h * 31 + slotId.charCodeAt(i)) % 1000003
  return h % 11 === 0
}

function decorate(slot, mine, today) {
  const res = rules.judge(slot, { today: today, mySlotIds: mine })
  return Object.assign({}, slot, {
    state: res.state,
    judge: res,
    labelText: rules.STATE_LABEL[res.state].text,
    labelColor: rules.STATE_LABEL[res.state].color,
    rank: rules.STATE_LABEL[res.state].rank,
    bandText: mock.periodsText(slot)
  })
}

function listSlots(params) {
  const today = rules.fmtDate(new Date())
  const mine = activeSlotIds()
  const all = mock.slotsOf(params.type, params.date, params.campus).map(function (s) {
    return decorate(s, mine, today)
  })
  let list = all
  if (params.onlyAvailable) {
    list = all.filter(function (s) {
      return s.state === 'available' || s.state === 'available_need_audit' || s.state === 'booked_by_me'
    })
  }
  list = list.slice().sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank
    if (a.walkMin !== b.walkMin) return a.walkMin - b.walkMin
    return a.slotId < b.slotId ? -1 : 1
  })
  const summary = { available: 0, available_need_audit: 0, full: 0, closed: 0, other: 0 }
  all.forEach(function (s) {
    if (summary[s.state] !== undefined) summary[s.state] += 1
    else summary.other += 1
  })
  return { list: list, summary: summary }
}

function getSlot(params) {
  const slot = mock.findSlot(params.type, params.resourceId, params.date, params.bandKey)
  if (!slot) return null
  const today = rules.fmtDate(new Date())
  return decorate(slot, activeSlotIds(), today)
}

function getBinding(provider) {
  return { provider: provider, bound: !!loadBindings()[provider] }
}

function setBinding(provider, bound) {
  const b = loadBindings()
  b[provider] = bound
  write(KEY_BINDINGS, b)
  return b
}

function hold(params) {
  return delay(420).then(function () {
    const key = params.idempotencyKey || idempotencyKey(params.slotId)
    const holds = loadHolds()
    if (holds[key] && holds[key].expireAt > Date.now()) {
      return { ok: true, holdId: holds[key].holdId, expireAt: holds[key].expireAt, reused: true }
    }
    if (shouldFail(params.slotId)) {
      return { ok: false, code: 'SLOT_TAKEN', message: '这个时段刚好被约走了' }
    }
    if (!loadBindings()[params.provider]) {
      return { ok: false, code: 'AUTH_EXPIRED', message: '授权过期，重新绑定后继续' }
    }
    const holdId = 'H' + Date.now() + Math.floor(Math.random() * 900 + 100)
    const expireAt = Date.now() + HOLD_TTL
    holds[key] = { holdId: holdId, slotId: params.slotId, expireAt: expireAt }
    write(KEY_HOLDS, holds)
    return { ok: true, holdId: holdId, expireAt: expireAt }
  })
}

function statusFor(slot) {
  if (slot && rules.RULES[slot.type] && rules.RULES[slot.type].requiresAudit) return 'pending_audit'
  return 'confirmed'
}

function submit(params) {
  const slot = params.slot
  return delay(700).then(function () {
    const orders = loadOrders()
    const key = params.idempotencyKey || idempotencyKey(slot.slotId)
    if (orders[key]) {
      return { ok: true, orderId: orders[key].orderId, status: orders[key].status, duplicate: true }
    }
    const holds = loadHolds()
    const holdRec = holds[key]
    if (!holdRec || holdRec.expireAt < Date.now()) {
      return { ok: false, code: 'HOLD_EXPIRED', message: '锁位已超时，重新提交' }
    }
    if (!loadBindings()[slot.providerId]) {
      return { ok: false, code: 'AUTH_EXPIRED', message: '授权过期，重新绑定后继续' }
    }
    if (slot.capability === 'A0') {
      return { ok: false, code: 'UNSUPPORTED', message: '该园区暂不支持站内预约' }
    }
    const status = statusFor(slot)
    const now = Date.now()
    const rule = rules.RULES[slot.type] || {}
    const order = {
      orderId: 'ORD' + now,
      idempotencyKey: key,
      slotId: slot.slotId,
      type: slot.type,
      typeLabel: rule.label,
      providerId: slot.providerId,
      capability: slot.capability,
      resourceId: slot.resourceId,
      building: slot.building,
      room: slot.room,
      when: slot.when,
      bandKey: slot.bandKey,
      bandLabel: slot.bandLabel,
      status: status,
      rawStatus: status === 'pending_audit' ? 'APPLIED' : 'CONFIRMED',
      createdAt: now,
      updatedAt: now,
      form: params.form || {},
      audit: rule.requiresAudit
        ? {
            auditor: rules.auditTextOf(rule),
            chain: rule.auditChain || [rule.auditor],
            stage: 0
          }
        : null,
      checkIn: rule.requiresCheckIn
        ? {
            required: true,
            windowStart: slot.when.date + ' ' + slot.when.start,
            windowEnd: slot.when.date + ' ' + slot.when.end,
            doneAt: null
          }
        : null,
      fee: rule.deposit ? { deposit: rule.deposit, currency: 'CNY', refunded: false } : null,
      timeline: [
        { at: now, text: '锁位成功，占用保留 120 秒' },
        { at: now, text: status === 'pending_audit' ? '已提交，等' + rules.auditTextOf(rule) + '审批' : '平台回执已确认' }
      ]
    }
    orders[key] = order
    saveOrders(orders)
    return { ok: true, orderId: order.orderId, status: status }
  })
}

function getOrder(orderId) {
  const orders = loadOrders()
  const keys = Object.keys(orders)
  for (let i = 0; i < keys.length; i++) {
    if (orders[keys[i]].orderId === orderId) return orders[keys[i]]
  }
  return null
}

function updateOrder(orderId, patch) {
  const orders = loadOrders()
  const keys = Object.keys(orders)
  for (let i = 0; i < keys.length; i++) {
    if (orders[keys[i]].orderId === orderId) {
      const next = Object.assign({}, orders[keys[i]], patch, { updatedAt: Date.now() })
      orders[keys[i]] = next
      saveOrders(orders)
      return next
    }
  }
  return null
}

function listOrders() {
  const orders = loadOrders()
  const list = Object.keys(orders).map(function (k) {
    return orders[k]
  })
  list.sort(function (a, b) {
    return b.createdAt - a.createdAt
  })
  return list
}

function cancelLeadHours(type) {
  if (type === 'library_seat') return 0.5
  if (type === 'library_room') return 2
  return 0
}

function orderStart(order) {
  const d = order.when.date.split('-')
  const t = order.when.start.split(':')
  return new Date(Number(d[0]), Number(d[1]) - 1, Number(d[2]), Number(t[0]), Number(t[1])).getTime()
}

function cancel(orderId) {
  return delay(520).then(function () {
    const order = getOrder(orderId)
    if (!order) return { ok: false, code: 'NOT_FOUND', message: '订单不存在' }
    if (order.status === 'pending_audit') {
      return { ok: false, code: 'TOO_LATE', message: '审批中撤回需联系审批单位' }
    }
    const lead = cancelLeadHours(order.type) * 3600000
    if (orderStart(order) - Date.now() < lead) {
      return { ok: false, code: 'TOO_LATE', message: '已超出可取消时间，需走人工渠道' }
    }
    const next = updateOrder(orderId, {
      status: 'cancelled',
      rawStatus: 'CANCELLED',
      timeline: order.timeline.concat([{ at: Date.now(), text: '已取消，槽位释放' }])
    })
    return { ok: true, order: next }
  })
}

// 图书馆座位签退（清单里的签到 / 暂离 / 签退三连）
function checkOut(orderId) {
  return delay(400).then(function () {
    const order = getOrder(orderId)
    if (!order) return { ok: false, code: 'NOT_FOUND' }
    if (!order.checkIn || !order.checkIn.required) return { ok: false, code: 'NOT_REQUIRED', message: '该预约无需签退' }
    if (order.status !== 'checked_in') return { ok: false, code: 'BAD_STATE', message: '只有签到后才能签退' }
    const next = updateOrder(orderId, {
      status: 'used',
      rawStatus: 'CHECKED_OUT',
      timeline: order.timeline.concat([{ at: Date.now(), text: '已签退，座位释放' }])
    })
    return { ok: true, order: next }
  })
}

function checkIn(orderId) {
  return delay(480).then(function () {
    const order = getOrder(orderId)
    if (!order) return { ok: false, code: 'NOT_FOUND' }
    if (!order.checkIn || !order.checkIn.required) return { ok: false, code: 'NOT_REQUIRED', message: '该预约无需签到' }
    if (order.status !== 'confirmed') return { ok: false, code: 'BAD_STATE', message: '当前状态不能签到' }
    const next = updateOrder(orderId, {
      status: 'checked_in',
      rawStatus: 'CHECKED_IN',
      checkIn: Object.assign({}, order.checkIn, { doneAt: Date.now() }),
      timeline: order.timeline.concat([{ at: Date.now(), text: '已签到，暂离保留 30 分钟' }])
    })
    return { ok: true, order: next }
  })
}

// 演示用：模拟服务端轮询拿到审核结果
function simulateAudit(orderId, pass) {
  const order = getOrder(orderId)
  if (!order) return null
  const now = Date.now()
  const status = pass ? 'confirmed' : 'auto_revoked'
  return updateOrder(orderId, {
    status: status,
    rawStatus: pass ? 'APPROVED' : 'AUTO_REVOKED',
    timeline: order.timeline.concat([
      { at: now, text: pass ? '审批通过' : '审批未通过或超时释放' }
    ])
  })
}

module.exports = {
  USER: USER,
  listSlots: listSlots,
  getSlot: getSlot,
  getBinding: getBinding,
  setBinding: setBinding,
  hold: hold,
  submit: submit,
  getOrder: getOrder,
  listOrders: listOrders,
  cancel: cancel,
  checkIn: checkIn,
  checkOut: checkOut,
  simulateAudit: simulateAudit,
  idempotencyKey: idempotencyKey
}
