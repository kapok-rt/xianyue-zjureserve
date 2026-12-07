// utils/rules.js —— 三类资源的窗口规则与六态判定
// 规则口径以《预约》渠道清单原文起底，缺口标「待核验」，不拿推测值上线。
// 判定顺序固定：规则拦截 → 我的订单 → 窗口 → 占用 → 审批

const RULES = {
  // 公共教室借用：师生提前 1 天，CAS 与 Access-Token，学院 → 安保 → 教务处三级审批
  classroom_borrow: {
    label: '公共教室借用',
    openDaysAhead: 1,
    releaseTime: '待核验',
    blockedWeekdays: [],
    requiresAudit: true,
    auditChain: ['学院', '安保', '教务处'],
    requiresCheckIn: false,
    cancelRule: '提交后在订单页撤回，需告知审批单位',
    penalty: '清单未记载',
    note: '三级审批，释放时刻与周末限制待核验'
  },
  classroom_study: {
    label: '空教室自习',
    readonly: true,
    requiresAudit: false,
    requiresCheckIn: false,
    cancelRule: '无需预约，先到先坐',
    penalty: '无',
    note: '只读占用表，不产生订单'
  },
  // 图书馆座位：馆舍区域、日期时段、选座、取消、签到 / 暂离 / 签退
  library_seat: {
    label: '图书馆座位',
    openDaysAhead: 1,
    releaseTime: '待核验',
    blockedWeekdays: [],
    requiresAudit: false,
    requiresCheckIn: true,
    requiresSignOut: true,
    cancelRule: '开始前 30 分钟可取消（待核验）',
    penalty: '未签到座位释放，累计后果待核验',
    note: '签到、暂离、签退全在站内完成'
  },
  // 图书馆研讨间：多人研讨间与单人研习空间，部分需成员确认和审批
  library_room: {
    label: '图书馆研讨间',
    openDaysAhead: 1,
    releaseTime: '待核验',
    blockedWeekdays: [],
    requiresAudit: true,
    auditor: '图书馆',
    requiresCheckIn: true,
    minMembers: 3,
    cancelRule: '开始前 2 小时可取消（待核验）',
    penalty: '成员未确认则单失效',
    note: '多人研讨间需 3 人以上，部分时段需审批'
  },
  // 毕至居共享厨房：学生公寓公众号，选房间、日期、场次，提交申请并查本人记录
  bijiju: {
    label: '毕至居共享厨房',
    openDaysAhead: 1,
    releaseTime: '待核验',
    blockedWeekdays: [],
    requiresAudit: true,
    auditor: '学生公寓',
    requiresCheckIn: false,
    cancelRule: '提交后可撤回，也可在原渠道操作',
    penalty: '清单未记载',
    note: '原渠道可查本人记录，这里同步一份镜像'
  }
}

const STATE_LABEL = {
  available: { text: '可约', color: '#2E7D32', rank: 1 },
  available_need_audit: { text: '可约需审批', color: '#F9A825', rank: 2 },
  booked_by_me: { text: '你的预约', color: '#1565C0', rank: 3 },
  held_by_other: { text: '他人锁位中', color: '#9E9E9E', rank: 8 },
  full: { text: '已满', color: '#9E9E9E', rank: 9 },
  closed: { text: '未开放', color: '#9E9E9E', rank: 10 },
  blocked: { text: '渠道不适用', color: '#BDBDBD', rank: 11 },
  unknown: { text: '状态未知', color: '#8D6E63', rank: 12 }
}

function pad(n) {
  return n < 10 ? '0' + n : '' + n
}

function fmtDate(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function parseDate(str) {
  const p = str.split('-')
  return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]))
}

function addDays(str, n) {
  const d = parseDate(str)
  d.setDate(d.getDate() + n)
  return fmtDate(d)
}

function weekdayOf(str) {
  return parseDate(str).getDay()
}

function diffDays(a, b) {
  return Math.round((parseDate(b) - parseDate(a)) / 86400000)
}

function weekdayText(str) {
  return '周' + ['日', '一', '二', '三', '四', '五', '六'][weekdayOf(str)]
}

function auditTextOf(rule) {
  if (rule.auditChain && rule.auditChain.length) return rule.auditChain.join(' → ')
  return rule.auditor || '审批单位'
}

// slot: { slotId, type, when: { date, start, end, periods } }
// ctx:  { today, mySlotIds }
function judge(slot, ctx) {
  const rule = RULES[slot.type] || {}
  const today = ctx.today

  if (rule.blockedWeekdays && rule.blockedWeekdays.indexOf(weekdayOf(slot.when.date)) >= 0) {
    return {
      state: 'blocked',
      reason: '该渠道此日不可约',
      hint: '最近的可用日期是 ' + addDays(slot.when.date, 1)
    }
  }

  if (rule.readonly) {
    return { state: slot.occupied === 'full' ? 'full' : 'available', readonly: true }
  }

  if (ctx.mySlotIds && ctx.mySlotIds.indexOf(slot.slotId) >= 0) {
    return { state: 'booked_by_me' }
  }

  const openDate = addDays(slot.when.date, -(rule.openDaysAhead || 0))
  if (openDate > today) {
    return {
      state: 'closed',
      openAt: openDate + (rule.releaseTime && rule.releaseTime !== '待核验' ? ' ' + rule.releaseTime : ''),
      daysLeft: diffDays(today, openDate)
    }
  }

  if (slot.occupied === 'other_hold') {
    return { state: 'held_by_other', retryAfter: 30 }
  }
  if (slot.occupied === 'full') {
    return { state: 'full' }
  }
  if (slot.unknown) {
    return { state: 'unknown' }
  }

  if (rule.requiresAudit) {
    return { state: 'available_need_audit', audit: auditTextOf(rule) }
  }
  return { state: 'available' }
}

module.exports = {
  RULES: RULES,
  STATE_LABEL: STATE_LABEL,
  judge: judge,
  auditTextOf: auditTextOf,
  fmtDate: fmtDate,
  parseDate: parseDate,
  addDays: addDays,
  weekdayOf: weekdayOf,
  weekdayText: weekdayText,
  diffDays: diffDays
}
