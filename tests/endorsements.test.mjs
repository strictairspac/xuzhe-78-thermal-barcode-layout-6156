import assert from 'node:assert/strict'
import {
  reviewers,
  listEndorsements,
  approvedTrialSheets,
  upsertEndorsement,
  parseDecision,
  migrateLegacyHandoffs,
  buildVoucher,
} from './out/endorsements.mjs'

/** 最小化的内存 Storage，行为对齐 localStorage（含 key/length 枚举） */
class MemoryStorage {
  #map = new Map()
  get length() { return this.#map.size }
  key(index) { return Array.from(this.#map.keys())[index] ?? null }
  getItem(key) { return this.#map.has(key) ? this.#map.get(key) : null }
  setItem(key, value) { this.#map.set(key, String(value)) }
  removeItem(key) { this.#map.delete(key) }
  clear() { this.#map.clear() }
}

let passed = 0
function check(name, fn) {
  fn()
  passed += 1
  console.log('  ✓ ' + name)
}

const runId = 'run-wall-index-001'
const [jia, yi] = reviewers
let clock = 0
const now = () => new Date(Date.UTC(2026, 11, 11, 12, 0, clock++))
const uuid = (() => { let n = 0; return () => 'id-' + (++n) })()

console.log('场景一：两位复核员在两个窗口对同一校样并发签注，两条都要留下')
{
  // 两个窗口共享同一个底层 Storage（同一浏览器站点），但各自独立提交
  const store = new MemoryStorage()
  check('甲签「建议试印一张」', () => {
    const r = upsertEndorsement(store, { runId, reviewer: jia, note: '建议试印一张', now })
    assert.equal(r.status, 'created')
  })
  check('乙签「建议等实扫」，不覆盖甲的签注', () => {
    const r = upsertEndorsement(store, { runId, reviewer: yi, note: '建议等实扫', now })
    assert.equal(r.status, 'created')
  })
  check('重读能拿到两条原始签注，且分别挂在两人名下', () => {
    const rows = listEndorsements(store, runId)
    assert.equal(rows.length, 2)
    assert.deepEqual(rows.map(r => r.reviewerId).sort(), [jia.id, yi.id].sort())
    assert.equal(rows.find(r => r.reviewerId === jia.id).note, '建议试印一张')
    assert.equal(rows.find(r => r.reviewerId === yi.id).note, '建议等实扫')
  })
  check('结论被正确解析为结构化 decision', () => {
    const rows = listEndorsements(store, runId)
    assert.equal(rows.find(r => r.reviewerId === jia.id).decision, 'trial_one')
    assert.equal(rows.find(r => r.reviewerId === yi.id).decision, 'wait_scan')
  })

  console.log('场景二：截版员看清今晚准印张数')
  check('意见不一致（有等实扫）→ 今晚准印 0 张，保纸', () => {
    assert.equal(approvedTrialSheets(store, runId), 0)
  })
  check('全票「试印一张」→ 才放行 1 张', () => {
    const allTrial = new MemoryStorage()
    upsertEndorsement(allTrial, { runId, reviewer: jia, note: '建议试印一张', now })
    upsertEndorsement(allTrial, { runId, reviewer: yi, note: '建议试印一张', now })
    assert.equal(approvedTrialSheets(allTrial, runId), 1)
  })
  check('无人签注 → 准印 0 张', () => {
    assert.equal(approvedTrialSheets(new MemoryStorage(), runId), 0)
  })
}

console.log('场景三：同一人拿同一句签注重试，名下不重复，另一人的签注保留')
{
  const store = new MemoryStorage()
  upsertEndorsement(store, { runId, reviewer: jia, note: '建议试印一张', now })
  upsertEndorsement(store, { runId, reviewer: yi, note: '建议等实扫', now })
  const before = listEndorsements(store, runId)

  check('甲用同一句重试 → duplicated，总数仍为 2', () => {
    const r = upsertEndorsement(store, { runId, reviewer: jia, note: '建议试印一张', now })
    assert.equal(r.status, 'duplicated')
    assert.equal(listEndorsements(store, runId).length, 2)
  })
  check('重试不改动首次签发时间', () => {
    const jiaRow = listEndorsements(store, runId).find(r => r.reviewerId === jia.id)
    const original = before.find(r => r.reviewerId === jia.id)
    assert.equal(jiaRow.at, original.at)
    assert.equal(jiaRow.updatedAt, original.updatedAt)
  })
  check('乙的签注原样保留', () => {
    const yiRow = listEndorsements(store, runId).find(r => r.reviewerId === yi.id)
    assert.equal(yiRow.note, '建议等实扫')
  })

  console.log('场景四：复核员改主意，只覆盖本人那一条')
  check('甲改签「建议等实扫」→ updated，仍只有两条', () => {
    const r = upsertEndorsement(store, { runId, reviewer: jia, note: '建议等实扫', now })
    assert.equal(r.status, 'updated')
    const rows = listEndorsements(store, runId)
    assert.equal(rows.length, 2)
    assert.equal(rows.find(x => x.reviewerId === jia.id).decision, 'wait_scan')
    assert.equal(rows.find(x => x.reviewerId === yi.id).decision, 'wait_scan')
  })
  check('改主意后两人都等实扫 → 准印 0 张', () => {
    assert.equal(approvedTrialSheets(store, runId), 0)
  })
}

console.log('场景五：重开页面读取两条签注与准印张数的耗时（门槛 800ms，规模按 120 份校样 × 2 人）')
{
  const store = new MemoryStorage()
  // 铺满 120 份校样、每份 2 条签注 = 240 个独立 key
  for (let i = 0; i < 120; i += 1) {
    const id = 'run-' + String(i).padStart(3, '0')
    upsertEndorsement(store, { runId: id, reviewer: jia, note: '建议试印一张', now })
    upsertEndorsement(store, { runId: id, reviewer: yi, note: i === 0 ? '建议等实扫' : '建议等实扫', now })
  }
  assert.equal(store.length, 240)

  // 测量「重开页面 → 读到该单两条签注 + 准印张数」的读取路径
  const iterations = 200
  const started = process.hrtime.bigint()
  let rows = []
  let sheets = -1
  for (let i = 0; i < iterations; i += 1) {
    rows = listEndorsements(store, 'run-000')
    sheets = approvedTrialSheets(store, 'run-000')
  }
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6
  const avgMs = elapsedMs / iterations

  check('目标单读到 2 条签注且准印 0 张', () => {
    assert.equal(rows.length, 2)
    assert.equal(sheets, 0)
  })
  check('单次平均读取 ' + avgMs.toFixed(3) + 'ms，远低于 800ms 上限', () => {
    assert.ok(avgMs < 800, '平均耗时 ' + avgMs + 'ms 超过 800ms')
  })
  console.log('    240 个签注 key 下，单次读取平均 ' + avgMs.toFixed(3) + 'ms（上限 800ms）')
}

console.log('场景六：旧版整单 handoffs 迁移，迁移后清空旧数组')
{
  const store = new MemoryStorage()
  const legacy = [
    { runId: 'legacy-run', at: new Date(Date.UTC(2026, 10, 1)).toISOString(), note: '建议试印一张' },
  ]
  let cleared = false
  const migrated = migrateLegacyHandoffs(store, legacy, () => { cleared = true }, uuid)
  check('迁移出 1 条独立签注，旧数组被清空', () => {
    assert.equal(migrated.length, 1)
    assert.equal(cleared, true)
    assert.equal(listEndorsements(store, 'legacy-run').length, 1)
  })
}

console.log('场景七：交接凭证导出包含全部原签注、准印张数与批次规模')
{
  const store = new MemoryStorage()
  upsertEndorsement(store, { runId, reviewer: jia, note: '建议试印一张', now })
  upsertEndorsement(store, { runId, reviewer: yi, note: '建议等实扫', now })
  const run = { id: runId, scenario: '墙面索引 A12-03' }
  const voucher = buildVoucher(store, run, 120)
  check('凭证含 120 批次、两条签注、准印 0 张', () => {
    assert.equal(voucher.batchSize, 120)
    assert.equal(voucher.endorsements.length, 2)
    assert.equal(voucher.approvedTrialSheets, 0)
  })
}

console.log('附：决策解析的保守默认')
{
  check('无法识别的文字默认按等实扫处理（最保守，保纸）', () => {
    assert.equal(parseDecision('随便写的意见'), 'wait_scan')
    assert.equal(parseDecision('建议试印一张'), 'trial_one')
  })
}

console.log('\n全部通过：' + passed + ' 项断言')
