import { fields, seedRecords } from '../domain/records'
import { controls } from '../domain/controls'
import {
  readState,
  writeState,
  readSessionReviewer,
  writeSessionReviewer,
  clearSessionReviewer,
} from './storage'
import { evaluate } from '../domain/analysis'
import { validateFields } from './validation'
import {
  reviewers,
  listEndorsements,
  approvedTrialSheets,
  upsertEndorsement,
  migrateLegacyHandoffs,
} from './endorsements'
import type { Endorsement, Item, Parameters, Role, Snapshot, State } from './types'

const DEFAULT_BATCH_SIZE = 120

export function createWorkspace() {
  const initial = readState() ?? {
    items: structuredClone(seedRecords),
    runs: [],
    handoffs: [],
    role: 'operator',
    batchSize: DEFAULT_BATCH_SIZE,
  }
  let current: State = { batchSize: DEFAULT_BATCH_SIZE, ...initial }
  const observers = new Set<() => void>()

  function notify() {
    for (const refresh of observers) refresh()
  }

  function commit(next: State) {
    const error = writeState(next)
    if (!error) {
      current = next
      notify()
    }
    return error
  }

  // 旧版整单 handoffs（一单只能留一条、会互相覆盖）迁移到独立签注 key
  if (current.handoffs.length) {
    migrateLegacyHandoffs(
      localStorage,
      current.handoffs,
      () => {
        current = { ...current, handoffs: [] }
        writeState(current)
      },
      () => crypto.randomUUID(),
    )
  }

  // 其他窗口写入签注（独立 key）或更新主状态时，本窗口自动刷新到最新视图
  window.addEventListener('storage', event => {
    if (event.key === null) {
      current = readState() ?? current
      notify()
      return
    }
    if (event.key.includes(':endorsement:') || event.key.endsWith(':workspace:v1')) {
      if (event.key.endsWith(':workspace:v1')) current = readState() ?? current
      notify()
    }
  })

  function currentReviewer() {
    const reviewerId = readSessionReviewer()
    return reviewers.find(reviewer => reviewer.id === reviewerId)
  }

  return {
    state: () => current,
    reviewers,
    subscribe(refresh: () => void) {
      observers.add(refresh)
      return () => { observers.delete(refresh) }
    },
    role(role: Role) {
      if (role !== 'reviewer') clearSessionReviewer()
      return commit({ ...current, role })
    },
    /** 复核员在本窗口选择自己的身份（两个窗口互不影响） */
    chooseReviewer(reviewerId: string) {
      const reviewer = reviewers.find(item => item.id === reviewerId)
      if (!reviewer) return '请选择复核员身份。'
      writeSessionReviewer(reviewerId)
      notify()
      return ''
    },
    currentReviewer,
    /** 某份校样的全部原始签注 */
    endorsements(runId: string): Endorsement[] {
      return listEndorsements(localStorage, runId)
    },
    /** 今晚准印张数：全票试印为 1 张，否则 0 张 */
    approvedSheets(runId: string): number {
      return approvedTrialSheets(localStorage, runId)
    },
    batchSize(): number {
      return current.batchSize ?? DEFAULT_BATCH_SIZE
    },
    save(source: Item) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      const item = { ...source, name: source.name.trim(), group: source.group.trim(), values: { ...source.values } }
      if (!item.name || !item.group) return '请填写记录名称和分组。'
      const error = validateFields(fields, item.values)
      if (error) return error
      if (!item.id) return commit({ ...current, items: [...current.items, { ...item, id: crypto.randomUUID() }] })
      return commit({ ...current, items: current.items.map(existing => existing.id === item.id ? item : existing) })
    },
    remove(id: string) {
      if (current.role !== 'operator') return '当前身份仅可查看原始记录。'
      return commit({ ...current, items: current.items.filter(item => item.id !== id) })
    },
    run(parameters: Parameters, scenario: string, selected: string[]) {
      if (current.role === 'reader') return '访客仅可查看已有结论。'
      const items = current.items.filter(item => selected.includes(item.id))
      if (!items.length) return '请至少选择一条记录。'
      const error = validateFields(controls, parameters)
      if (error) return error
      try {
        const snapshot: Snapshot = {
          id: crypto.randomUUID(),
          at: new Date().toISOString(),
          scenario,
          parameters: { ...parameters },
          inputs: items.map(item => item.name + ' · ' + item.id),
          result: evaluate(items, parameters),
        }
        return commit({ ...current, runs: [snapshot, ...current.runs] })
      } catch {
        return '演算未完成，请检查当前输入和参数。'
      }
    },
    /**
     * 复核员签注。签注写入独立 key（按校样+复核员隔离）：
     * 同一校样两名复核员同时提交互不覆盖；同一人重复提交同一句不重复记账；
     * 改主意只覆盖本人那一条，另一人的签注原样保留。
     */
    sign(runId: string, note: string) {
      if (current.role !== 'reviewer') return '请切换到复核员后签发。'
      const reviewer = currentReviewer()
      if (!reviewer) return '请先选择复核员身份再签发。'
      if (!note.trim()) return '请填写交接说明。'
      if (!current.runs.some(run => run.id === runId)) return '这份演算记录已经不存在。'
      try {
        const outcome = upsertEndorsement(localStorage, { runId, reviewer, note })
        notify()
        if (outcome.status === 'duplicated') return '这句签注你已经提交过，未重复记账。'
        if (outcome.status === 'updated') return '已更新你名下的签注，另一人的原签注保留不变。'
        return ''
      } catch {
        return '签注未能保存，请释放浏览器存储空间后重试。'
      }
    },
  }
}

export const workspace = createWorkspace()
