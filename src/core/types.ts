export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone; color?: string; filled?: boolean }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }

/** 复核员的签注结论：试印一张，或等明早实扫 */
export type EndorsementDecision = 'trial_one' | 'wait_scan'

/** 一名复核员在一份校样（演算单）上的原始签注，按 校样+复核员 独立存储 */
export type Endorsement = {
  runId: string
  reviewerId: string
  reviewerName: string
  decision: EndorsementDecision
  note: string
  at: string
  updatedAt: string
}

/** 旧版单条交接签发记录，仅用于历史数据迁移 */
export type Handoff = { runId: string; at: string; note: string }
export type State = {
  items: Item[]
  runs: Snapshot[]
  /** 旧版整单签发字段；新版签注已迁至独立 key，迁移完成后留空数组 */
  handoffs: Handoff[]
  role: Role
  /** 本批校样份数（明早整批开印的规模） */
  batchSize?: number
}
