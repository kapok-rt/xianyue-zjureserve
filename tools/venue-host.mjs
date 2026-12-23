// 仅供外部 zju-skill/lib/tyys/venue.ts 使用。由本机适配器提供登录和请求，
// 不读取该 CLI 的账号、持久化会话、缓存或写入开关。
export class SessionStore {
  load() {}
  save() {}
  clear() {}
}
export const writeAllowed = () => false
export class AuthExpired extends Error {}
export class NeedsUser extends Error {}
export class RateLimited extends Error {}
export class RemoteRejected extends Error {}
export class BadResponse extends Error {}
export class ConfigError extends Error {}
export class WriteGateClosed extends Error {}

// 只使用 VenueClient.request；CLI 的初始化、磁盘和网页解析功能不开放。
function unavailable() { throw new ConfigError() }
export const paths = { cache: unavailable }
export const requirements = {}
export { unavailable as Zjuam, unavailable as openContext, unavailable as readJson,
  unavailable as writeJson, unavailable as htmlToText }
