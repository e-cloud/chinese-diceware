/**
 * S1 临时运行状态检测：仅判断 Web Crypto 的密码学安全随机源是否存在。
 * 不生成随机数，也不作为正式密码生成流程的随机源封装（后续由 S2/S3 替换）。
 */
export function hasSecureRandom(): boolean {
  return typeof globalThis.crypto?.getRandomValues === 'function'
}
