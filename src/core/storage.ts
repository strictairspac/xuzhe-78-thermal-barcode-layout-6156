import { meta } from './workspace'
import type { Role, State } from './types'

const key = meta.slug + ':workspace:v1'
const reviewerKey = meta.slug + ':reviewer-session'
const reviewRole = 'reviewer'

export function readState(): State | undefined {
  try {
    const data = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (!data || !Array.isArray(data.items) || !Array.isArray(data.runs) || !Array.isArray(data.handoffs)) return
    if (!['operator', 'reviewer', 'reader'].includes(data.role)) return
    return data
  } catch {
    return undefined
  }
}

export function writeState(state: State) {
  try {
    localStorage.setItem(key, JSON.stringify(state))
    return ''
  } catch {
    return '浏览器无法保存本次更改，请释放存储空间后重试，或先导出交接凭证。'
  }
}

/**
 * 当前窗口的复核员身份放在 sessionStorage：同一台机器的两个窗口各自独立，
 * 不会因为切换标签而串用身份；关闭窗口后随会话清除。
 */
export function readSessionReviewer(): string | undefined {
  try {
    const value = sessionStorage.getItem(reviewerKey) ?? undefined
    return value || undefined
  } catch {
    return undefined
  }
}

export function writeSessionReviewer(reviewerId: string) {
  try {
    sessionStorage.setItem(reviewerKey, reviewerId)
  } catch {
    // sessionStorage 不可用时退回无身份状态，不影响签注数据本身
  }
}

export function clearSessionReviewer() {
  try {
    sessionStorage.removeItem(reviewerKey)
  } catch {
    // 忽略清除失败
  }
}

export { reviewRole }
