import type { Finding, Item, Parameters, PlotBlock, Result } from '../core/types'

type Dimensions = { printable: number; code: number; quiet: number; symbol: number }
const invalidData = /[^0-9A-Z .\-$/+%]/u
const epsilon = 1e-9
const mm = (value: number) => `${Number(value.toFixed(3))} mm`

function widthProof(forms: Dimensions[]): Result['plot']['layout'] {
  if (!forms.length) return undefined
  const width = Math.max(1, ...forms.map(form => Math.max(form.printable, form.symbol)))
  const blocks: PlotBlock[] = []
  for (const [index, form] of forms.entries()) {
    const y = index * 22 + 2
    const fits = form.symbol <= form.printable
    const offset = Math.max(0, Math.floor((form.printable - form.symbol) / 2))
    if (form.printable > 0) blocks.push({ x: 0, y: y + 11, width: form.printable, height: 5, tone: 'neutral' })
    blocks.push(
      { x: offset, y, width: form.quiet, height: 9, tone: 'neutral' },
      { x: offset + form.quiet, y, width: form.code, height: 9, tone: fits ? 'good' : 'warn' },
      { x: offset + form.quiet + form.code, y, width: form.quiet, height: 9, tone: 'neutral' },
    )
  }
  return { width, height: forms.length * 22, blocks }
}

export function evaluate(items: Item[], p: Parameters): Result {
  const dpi = Number(p.dpi)
  const element = Number(p.element)
  const extraMargin = Number(p.margin)
  const plot: Result['plot'] = { title: '可印带、符号占位和两端静区', unit: '点', variant: 'bars', marks: [] }
  if (!(Number.isInteger(dpi) && dpi > 0 && Number.isFinite(element + extraMargin) && element > 0 && extraMargin >= 0)) {
    return { headline: '请核对打印机参数', summary: '分辨率须为正整数，窄元素宽须大于零，额外留边不能为负。', metrics: [], findings: [], plot }
  }

  const density = dpi / 25.4
  const narrow = Math.max(1, Math.ceil(element * density - epsilon))
  const wide = Math.round(narrow * 2.5)
  const findings: Finding[] = []
  const layouts: Dimensions[] = []
  let overflow = 0
  let maxOver = 0
  for (const item of items) {
    const { values } = item
    const content = String(values.content)
    const labelWidth = Number(values.width)
    const stockMargin = Number(values.margin)
    const paperQuiet = Number(values.quiet)
    if (invalidData.test(content) || !content.trim()) {
      findings.push({ id: item.id, title: item.name, value: '数据字符无效', detail: '使用基本 Code 39 的大写字母、数字、空格和 - . $ / + %；输入无需含起止符。', tone: 'warn' })
      continue
    }
    if (!(Number.isFinite(labelWidth + stockMargin + paperQuiet) && labelWidth > 0 && stockMargin >= 0 && paperQuiet >= 0)) {
      findings.push({ id: item.id, title: item.name, value: '标签尺寸无效', detail: '标签宽须为正，设备留边与版房静区不能为负。', tone: 'warn' })
      continue
    }
    const labelDots = Math.floor(labelWidth * density + epsilon)
    const marginDots = Math.ceil((stockMargin + extraMargin) * density - epsilon)
    const printable = Math.max(0, labelDots - 2 * marginDots)
    const checksum = values.checksum === '含 Mod 43' ? 1 : 0
    const count = content.length + 2 + checksum
    const code = count * (6 * narrow + 3 * wide) + (count - 1) * narrow
    const quiet = Math.max(10 * narrow, Math.ceil(paperQuiet * density - epsilon))
    const symbol = code + 2 * quiet
    const balance = printable - symbol
    if (balance < 0) {
      overflow++
      maxOver = Math.max(maxOver, -balance)
    }
    layouts.push({ printable, code, quiet, symbol })
    plot.marks.push({ label: item.name, value: symbol, limit: printable, group: item.group })
    findings.push({
      id: item.id, title: item.name, value: balance < 0 ? `短 ${-balance} 点` : `余 ${balance} 点`, tone: balance < 0 ? 'warn' : 'good',
      detail: `${count} 个字符位（含起止符${checksum ? '及校验位' : ''}），符号 ${code} 点，两端静区各 ${quiet} 点，总占 ${symbol} 点（${mm(symbol / density)}）；可印 ${printable} 点。`,
    })
  }

  return {
    headline: !layouts.length ? '等待有效标签底稿' : overflow ? '有标签可印宽不足' : layouts.length < items.length ? '先回查未通过的底稿' : '全部标签横向尺寸可排',
    summary: `${dpi} DPI 下按每个元素的整数点宽计算。条带表示符号占位与两端静区，下方细线表示可印区。条带顺序与横条图和校样明细一致。这是横向尺寸校样，实际印样仍需核验。`,
    metrics: [
      { label: '尺寸通过', value: `${layouts.length - overflow} / ${items.length}`, detail: `另有 ${items.length - layouts.length} 款输入待修` },
      { label: '窄／宽元素', value: `${narrow} / ${wide} 点`, detail: `实际窄宽 ${mm(narrow / density)}，宽窄比 ${(wide / narrow).toFixed(2)}` },
      { label: '最大宽度缺口', value: `${maxOver} 点`, detail: `约 ${mm(maxOver / density)}` },
    ],
    findings,
    plot: { ...plot, layout: widthProof(layouts) },
  }
}
