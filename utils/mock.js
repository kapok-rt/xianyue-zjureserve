// utils/mock.js —— 资源索引 mock。真实实现替换为 gateway 的 provider 查询结果。
const rules = require('./rules')

const RESOURCES = [
  // 教室借用（A2）
  { resourceId: 'east1a-214', type: 'classroom_borrow', providerId: 'classroom', capability: 'A2', campus: 'zijingang', building: '东 1A', room: '214', capacity: 60, walkMin: 6 },
  { resourceId: 'east2b-305', type: 'classroom_borrow', providerId: 'classroom', capability: 'A2', campus: 'zijingang', building: '东 2B', room: '305', capacity: 45, walkMin: 9 },
  { resourceId: 'west1-501', type: 'classroom_borrow', providerId: 'classroom', capability: 'A2', campus: 'zijingang', building: '西 1', room: '501', capacity: 90, walkMin: 12 },
  { resourceId: 'mmw-403', type: 'classroom_borrow', providerId: 'classroom', capability: 'A2', campus: 'zijingang', building: '蒙民伟楼', room: '403 讨论室', capacity: 20, walkMin: 6 },

  // 空教室自习（A1 只读）
  { resourceId: 'east1a-201', type: 'classroom_study', providerId: 'classroom', capability: 'A1', campus: 'zijingang', building: '东 1A', room: '201', capacity: 60, walkMin: 5 },
  { resourceId: 'east1a-305', type: 'classroom_study', providerId: 'classroom', capability: 'A1', campus: 'zijingang', building: '东 1A', room: '305', capacity: 40, walkMin: 6 },
  { resourceId: 'west2-108', type: 'classroom_study', providerId: 'classroom', capability: 'A1', campus: 'zijingang', building: '西 2', room: '108', capacity: 80, walkMin: 11 },

  // 图书馆座位（A3）
  { resourceId: 'lib-jc-a31', type: 'library_seat', providerId: 'library', capability: 'A3', campus: 'zijingang', building: '基础馆 A 区', room: '座位 A-31', capacity: 1, walkMin: 8 },
  { resourceId: 'lib-jc-a32', type: 'library_seat', providerId: 'library', capability: 'A3', campus: 'zijingang', building: '基础馆 A 区', room: '座位 A-32', capacity: 1, walkMin: 8 },
  { resourceId: 'lib-ny-b12', type: 'library_seat', providerId: 'library', capability: 'A3', campus: 'zijingang', building: '农医馆 B 区', room: '座位 B-12', capacity: 1, walkMin: 14 },

  // 图书馆研讨间（A2，需成员确认）
  { resourceId: 'lib-room-301', type: 'library_room', providerId: 'library', capability: 'A2', campus: 'zijingang', building: '基础馆', room: '研讨间 301', capacity: 8, walkMin: 8 },
  { resourceId: 'lib-room-402', type: 'library_room', providerId: 'library', capability: 'A2', campus: 'zijingang', building: '农医馆', room: '研讨间 402', capacity: 6, walkMin: 14 },

  // 毕至居共享厨房（A2，学生公寓渠道）
  { resourceId: 'bjj-lantian-3', type: 'bijiju', providerId: 'bijiju', capability: 'A2', campus: 'zijingang', building: '蓝田 3 号楼', room: '毕至居共享厨房', capacity: 12, walkMin: 10 },
  { resourceId: 'bjj-yunfeng-2', type: 'bijiju', providerId: 'bijiju', capability: 'A2', campus: 'zijingang', building: '云峰 2 号楼', room: '毕至居共享厨房', capacity: 10, walkMin: 13 },

  // 国际校区图书馆讨论室（A0：INTL ID 独立体系，只展示不写单）
  { resourceId: 'intl-lib-d302', type: 'library_room', providerId: 'library', capability: 'A0', campus: 'haining', building: '国际校区图书馆', room: '讨论室 D-302', capacity: 4, walkMin: 20 }
]

const BANDS = {
  classroom_borrow: [
    { key: 'AM', label: '上午', start: '08:00', end: '11:25', periods: [1, 2, 3, 4] },
    { key: 'PM', label: '下午', start: '13:30', end: '17:05', periods: [5, 6, 7, 8] },
    { key: 'EV', label: '晚上', start: '18:30', end: '21:15', periods: [9, 10, 11] }
  ],
  classroom_study: [
    { key: 'AM', label: '上午', start: '08:00', end: '11:25', periods: [1, 2, 3, 4] },
    { key: 'PM', label: '下午', start: '13:30', end: '17:05', periods: [5, 6, 7, 8] },
    { key: 'EV', label: '晚上', start: '18:30', end: '21:15', periods: [9, 10, 11] }
  ],
  library_seat: [
    { key: 'AM', label: '上午', start: '08:30', end: '11:30', periods: [] },
    { key: 'PM', label: '下午', start: '14:00', end: '17:00', periods: [] },
    { key: 'EV', label: '晚上', start: '18:30', end: '21:30', periods: [] }
  ],
  library_room: [
    { key: 'AM', label: '上午', start: '08:30', end: '11:30', periods: [] },
    { key: 'PM', label: '下午', start: '14:00', end: '17:00', periods: [] },
    { key: 'EV', label: '晚上', start: '18:30', end: '21:30', periods: [] }
  ],
  bijiju: [
    { key: 'B10', label: '10:00-12:00', start: '10:00', end: '12:00', periods: [] },
    { key: 'B14', label: '14:00-16:00', start: '14:00', end: '16:00', periods: [] },
    { key: 'B1630', label: '16:30-18:30', start: '16:30', end: '18:30', periods: [] },
    { key: 'B19', label: '19:00-21:00', start: '19:00', end: '21:00', periods: [] }
  ]
}

const TYPE_PREFIX = {
  classroom_borrow: 'cls',
  classroom_study: 'cls',
  library_seat: 'lib',
  library_room: 'lib',
  bijiju: 'bjj'
}

function hash(str) {
  let h = 7
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) % 1000003
  }
  return h
}

function makeSlotId(type, resourceId, date, bandKey) {
  return [TYPE_PREFIX[type], resourceId, date, bandKey].join(':')
}

function occupiedOf(slotId) {
  const h = hash(slotId) % 100
  if (h < 8) return 'full'
  if (h < 14) return 'other_hold'
  return 'free'
}

// 返回某类型在某天的全部槽（未判定状态，状态由 rules.judge 计算）
function slotsOf(type, date, campus) {
  const bands = BANDS[type] || BANDS.classroom_borrow
  const out = []
  RESOURCES.forEach(function (r) {
    if (r.type !== type) return
    if (campus && r.campus !== campus) return
    bands.forEach(function (b) {
      const slotId = makeSlotId(type, r.resourceId, date, b.key)
      out.push({
        slotId: slotId,
        resourceId: r.resourceId,
        type: type,
        providerId: r.providerId,
        capability: r.capability,
        campus: r.campus,
        building: r.building,
        room: r.room,
        capacity: r.capacity,
        walkMin: r.walkMin,
        bandKey: b.key,
        bandLabel: b.label,
        when: { date: date, start: b.start, end: b.end, periods: b.periods },
        occupied: occupiedOf(slotId)
      })
    })
  })
  return out
}

function findSlot(type, resourceId, date, bandKey) {
  const all = slotsOf(type, date)
  for (let i = 0; i < all.length; i++) {
    if (all[i].resourceId === resourceId && all[i].bandKey === bandKey) return all[i]
  }
  return null
}

function periodsText(slot) {
  if (!slot.when.periods || !slot.when.periods.length) return ''
  return '第 ' + slot.when.periods[0] + '-' + slot.when.periods[slot.when.periods.length - 1] + ' 节'
}

module.exports = {
  RESOURCES: RESOURCES,
  BANDS: BANDS,
  slotsOf: slotsOf,
  findSlot: findSlot,
  periodsText: periodsText,
  ruleOf: function (type) {
    return rules.RULES[type]
  }
}
