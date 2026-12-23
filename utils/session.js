// 平台会话只保留在当前进程。切换或失效时，旧请求的结果也随之作废。
const active = new Map()
const listeners = new Set()
const prompts = {
  library: '登录后查询所选馆舍的座位余量。',
  bus: '请登录后查询本部班车余票。',
  piano: '请登录后查询公共琴房。',
  classroom: '请登录后查询可借教室。'
}

function end(platform) {
  const previous = active.get(platform)
  if (!previous) return
  active.delete(platform)
  clearTimeout(previous.timer)
  listeners.forEach(listener => listener(platform))
}

function clear() {
  Array.from(active.keys()).forEach(end)
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// 图书馆由 SDK 持有会话。只在首次受限查询成功后登记，不导出其授权串。
function establish(platform, { client, authorization, expiresAt }) {
  const valid = ['library', 'piano', 'classroom'].includes(platform) ? client && typeof client.fetch === 'function' :
    platform === 'bus' && typeof authorization === 'string' && authorization.trim() && !/[\r\n]/.test(authorization)
  if (!valid ||
      !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new Error('未取得有效的平台授权。')
  }
  end(platform)
  const entry = { value: platform === 'bus' ? authorization : client, expiresAt }
  active.set(platform, entry)
  function expire() {
    if (active.get(platform) !== entry) return
    const ms = expiresAt - Date.now()
    if (ms <= 0) end(platform)
    else entry.timer = setTimeout(expire, Math.min(ms, 2147483647))
  }
  expire()
}

function signedIn(platform) {
  const entry = active.get(platform)
  if (entry && entry.expiresAt <= Date.now()) end(platform)
  return active.has(platform)
}

function required(platform) {
  const error = new Error(prompts[platform])
  error.code = 'AUTH'
  return error
}

async function authorized(platform, read) {
  if (!signedIn(platform)) throw required(platform)
  const current = active.get(platform)
  try {
    const result = await read(current.value)
    if (!signedIn(platform) || active.get(platform) !== current) throw required(platform)
    return result
  } catch (error) {
    if (active.get(platform) !== current) throw required(platform)
    if (error.code !== 'AUTH') throw error
    end(platform)
    throw required(platform)
  }
}

module.exports = { establish, signedIn, authorized, subscribe, end, clear }
