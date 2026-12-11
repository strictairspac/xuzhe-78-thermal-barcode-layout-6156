import { meta } from './workspace'
import type { Endorsement, EndorsementDecision, Handoff, Snapshot } from './types'

/**
 * 签注存储设计：
 * 每名复核员在每份校样上的签注，各自占用一个独立的 Storage key
 * （`<slug>:endorsement:<runId>:<reviewerId>`）。
 *
 * 关键性质：
 * - 单条 setItem 是原子操作，不经过「读全量→改→写全量」，因此两个窗口
 *   同时给同一份校样签注时，写入的是两个不同的 key，互不覆盖，杜绝丢失更新。
 * - key 中带 reviewerId，同一名复核员重复提交同一句签注会命中同一 key，
 *   内容相同时直接返回 duplicated，名下不会重复记账（天然幂等）。
 * - 读取只解析签注 key 本身，数据量等于签条数，无整库序列化开销。
 */
const prefix = meta.slug + ':endorsement:'
const decisionKey = { trial_one: '试印一张', wait_scan: '等实扫' } as const
const keywordDecision: Array<[string, EndorsementDecision]> = [
  ['试印', 'trial_one'],
  ['等实扫', 'wait_scan'],
  ['实扫', 'wait_scan'],
  ['等待', 'wait_scan'],
]

export type Reviewer = { id: string; name: string }

/** 演示用复核员名单：两位复核员在同一台机器的两个窗口分别登录 */
export const reviewers: Reviewer[] = [
  { id: 'reviewer-01', name: '复核员甲' },
  { id: 'reviewer-02', name: '复核员乙' },
]

function storageKey(runId: string, reviewerId: string) {
  return prefix + runId + ':' + reviewerId
}

export function decisionLabel(decision: EndorsementDecision) {
  return decisionKey[decision]
}

/** 把签注文字归一化成结构化结论；无法识别时默认按最保守的「等实扫」处理 */
export function parseDecision(note: string): EndorsementDecision {
  const text = note.trim()
  for (const [keyword, decision] of keywordDecision) {
    if (text.includes(keyword)) return decision
  }
  return 'wait_scan'
}

function readEndorsement(store: Storage, key: string): Endorsement | undefined {
  try {
    const data = JSON.parse(store.getItem(key) ?? 'null')
    if (!data || typeof data.runId !== 'string' || typeof data.reviewerId !== 'string') return
    if (!['trial_one', 'wait_scan'].includes(data.decision)) return
    return data as Endorsement
  } catch {
    return
  }
}

/** 列出某一份校样（或全部校样）的原始签注，按签发时间先后排列 */
export function listEndorsements(store: Storage, runId?: string): Endorsement[] {
  const rows: Endorsement[] = []
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index)
    if (!key || !key.startsWith(prefix)) continue
    if (runId && !key.startsWith(prefix + runId + ':')) continue
    const row = readEndorsement(store, key)
    if (row) rows.push(row)
  }
  return rows.sort((a, b) => a.at.localeCompare(b.at))
}

/**
 * 今晚准印张数。
 * 纸面排得下但还没有实物扫读结果，试印的这一张若扫不出就要报废。
 * 因此只有全部复核员一致「试印一张」才放行 1 张；
 * 只要有一人「等实扫」，今晚准印 0 张，整批留到明早凭实扫开印，保住库管的纸。
 */
export function approvedTrialSheets(store: Storage, runId: string): number {
  const rows = listEndorsements(store, runId)
  if (!rows.length) return 0
  return rows.every(row => row.decision === 'trial_one') ? 1 : 0
}

export type SignOutcome =
  | { status: 'created'; endorsement: Endorsement }
  | { status: 'updated'; endorsement: Endorsement; previous: Endorsement }
  | { status: 'duplicated'; endorsement: Endorsement }

/**
 * 幂等签注。同一校样 + 同一复核员命中同一存储 key：
 * - 结论与原文都没变 → duplicated，不重复记账、不改时间戳；
 * - 内容有变 → updated，只覆盖本人这一条，其他人的签注在别的 key 上原样保留。
 */
export function upsertEndorsement(
  store: Storage,
  input: { runId: string; reviewer: Reviewer; note: string; now?: () => Date; randomId?: () => string },
): SignOutcome {
  const at = (input.now ?? (() => new Date()))().toISOString()
  const key = storageKey(input.runId, input.reviewer.id)
  const previous = readEndorsement(store, key)
  const next: Endorsement = {
    runId: input.runId,
    reviewerId: input.reviewer.id,
    reviewerName: input.reviewer.name,
    decision: parseDecision(input.note),
    note: input.note.trim(),
    at: previous?.at ?? at,
    updatedAt: at,
  }
  if (previous && previous.decision === next.decision && previous.note === next.note) {
    return { status: 'duplicated', endorsement: previous }
  }
  store.setItem(key, JSON.stringify(next))
  return previous
    ? { status: 'updated', endorsement: next, previous }
    : { status: 'created', endorsement: next }
}

/**
 * 迁移旧版整单 handoffs。旧结构一个校样只能留一条且会互相覆盖，
 * 这里把仍存在的历史记录归到迁移复核员名下的独立 key，之后清空旧数组，
 * 避免旧数据在读取时再次参与覆盖。迁移本身只跑一次。
 */
export function migrateLegacyHandoffs(
  store: Storage,
  legacy: Handoff[],
  clearLegacy: () => void,
  randomId: () => string,
): Endorsement[] {
  if (!legacy.length) return []
  const migrated: Endorsement[] = []
  for (const handoff of legacy) {
    const reviewer: Reviewer = { id: 'legacy-' + randomId(), name: '历史复核员' }
    const result = upsertEndorsement(store, {
      runId: handoff.runId,
      reviewer,
      note: handoff.note,
      now: () => new Date(handoff.at),
    })
    migrated.push(result.endorsement)
  }
  clearLegacy()
  return migrated
}

/** 导出交接凭证时，把同一校样的全部原签注与准印张数一并打包 */
export function buildVoucher(store: Storage, run: Snapshot, batchSize: number) {
  const endorsements = listEndorsements(store, run.id)
  return {
    workspace: meta.title,
    batchSize,
    run,
    approvedTrialSheets: approvedTrialSheets(store, run.id),
    endorsements,
  }
}
