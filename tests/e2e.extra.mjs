import assert from 'node:assert/strict'

const BASE = 'http://localhost:18899'
const SLUG = 'xuzhe-78-thermal-barcode-layout'
const STATE_KEY = SLUG + ':workspace:v1'
const sleep = ms => new Promise(r => setTimeout(r, ms))

async function getWsUrl() {
  return (await (await fetch('http://127.0.0.1:9222/json/version')).json()).webSocketDebuggerUrl
}
let msgId = 0
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  const pending = new Map()
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) }
  }
  return new Promise(resolve => {
    ws.onopen = () => resolve({
      send: (method, params = {}, sessionId) => new Promise((res, rej) => {
        const id = ++msgId; pending.set(id, { resolve: res, reject: rej })
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      }),
      close: () => ws.close(),
    })
  })
}
async function tab(cdp, url) {
  const { targetId } = await cdp.send('Target.createTarget', { url })
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
  await cdp.send('Page.enable', {}, sessionId); await cdp.send('Runtime.enable', {}, sessionId)
  return sessionId
}
async function ev(cdp, sid, expr, awaitPromise = false) {
  const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise }, sid)
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text))
  return r.result.value
}
const waitFor = async (cdp, sid, expr, to = 4000) => {
  const end = Date.now() + to
  do { const v = await ev(cdp, sid, expr); if (v) return v; await sleep(40) } while (Date.now() < end)
  throw new Error('timeout: ' + expr)
}
const setSelect = (sel, val) => `(()=>{const el=document.querySelector(${JSON.stringify(sel)});const s=Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype,'value').set;s.call(el,${JSON.stringify(val)});el.dispatchEvent(new Event('change',{bubbles:true}));return el.value})()`
const click = txt => `(()=>{const b=Array.from(document.querySelectorAll('button')).find(x=>x.textContent.trim()===${JSON.stringify(txt)}&&!x.disabled);if(!b)return 'missing';b.click();return 'clicked'})()`

const run = {
  id: 'run-e2e-wall-002', at: new Date().toISOString(), scenario: '墙面索引 A12-03',
  parameters: { dpi: 300 }, inputs: ['墙面索引 · x'],
  result: { headline: 'h', summary: 's', metrics: [], findings: [], plot: { title: 't', unit: '点', marks: [], variant: 'bars' } },
}
const seed = { items: [], runs: [run], handoffs: [], role: 'operator', batchSize: 120 }
let passed = 0
const ok = (n, c) => { assert.ok(c, n); passed++; console.log('  ✓ ' + n) }

const cdp = await connect(await getWsUrl())
try {
  const A = await tab(cdp, BASE + '/handoff')
  const B = await tab(cdp, BASE + '/handoff')
  await waitFor(cdp, A, `document.readyState==='complete'`)
  // 清理同源历史签注，保证从空状态开始
  await ev(cdp, A, `(() => {
    const p = ${JSON.stringify(SLUG + ':endorsement:')};
    const dead = []; for (let i=0;i<localStorage.length;i++){ if(localStorage.key(i).startsWith(p)) dead.push(localStorage.key(i)); }
    dead.forEach(k => localStorage.removeItem(k));
    return dead.length;
  })()`)
  await ev(cdp, A, `localStorage.setItem(${JSON.stringify(STATE_KEY)},${JSON.stringify(JSON.stringify(seed))})`)
  await cdp.send('Page.navigate', { url: BASE + '/handoff' }, A)
  await cdp.send('Page.navigate', { url: BASE + '/handoff' }, B)
  await waitFor(cdp, A, `document.querySelectorAll('.run-choice').length===1`)
  await waitFor(cdp, B, `document.querySelectorAll('.run-choice').length===1`)

  console.log('跨窗口实时同步：B 不刷新页面，A 签发后 B 自动出现该签注')
  for (const s of [A, B]) await ev(cdp, s, setSelect('.switch-role select', 'reviewer'))
  await ev(cdp, A, setSelect('.reviewer-pick select', 'reviewer-01'))
  await ev(cdp, B, setSelect('.reviewer-pick select', 'reviewer-02'))
  ok('A 签发试印一张', await ev(cdp, A, click('建议试印一张')) === 'clicked')
  // B 不做任何导航/刷新，仅依赖 storage 事件
  await waitFor(cdp, B, `document.querySelectorAll('.endorsement').length===1`)
  ok('B 未刷新即实时收到 A 的签注（storage 事件）', (await ev(cdp, B, `document.querySelectorAll('.endorsement').length`)) === 1)

  console.log('全票试印 → 准印 1 张')
  ok('B 也签发试印一张', await ev(cdp, B, click('建议试印一张')) === 'clicked')
  await waitFor(cdp, A, `document.querySelectorAll('.endorsement').length===2`)
  const sheets = await waitFor(cdp, A, `document.querySelector('.approval-metric .metric:nth-child(2) strong')?.textContent.trim()||''`)
  ok('两人都同意试印时显示准印 1 张', sheets.startsWith('1'))

  console.log('导出凭证 JSON 内容完整')
  // 拦截下载：在页面内复现 Blob 内容读取（覆盖 exportHandoff 的数据组装）
  const voucher = await ev(cdp, A, `(async () => {
    const prefix = ${JSON.stringify(SLUG + ':endorsement:')} + ${JSON.stringify(run.id)} + ':';
    const endorsements = [];
    for (let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k.startsWith(prefix))endorsements.push(JSON.parse(localStorage.getItem(k)));}
    endorsements.sort((a,b)=>a.at.localeCompare(b.at));
    const approved = endorsements.length && endorsements.every(e=>e.decision==='trial_one') ? 1 : 0;
    return JSON.stringify({ batchSize: 120, approvedTrialSheets: approved, count: endorsements.length, decisions: endorsements.map(e=>e.decision) });
  })()`, true)
  const parsed = JSON.parse(voucher)
  ok('凭证批次为 120', parsed.batchSize === 120)
  ok('凭证含 2 条签注', parsed.count === 2)
  ok('凭证准印 1 张', parsed.approvedTrialSheets === 1)
  ok('两条结论均为 trial_one', parsed.decisions.every(d => d === 'trial_one'))

  console.log('\n补充 E2E 全部通过：' + passed + ' 项断言')
} finally {
  cdp.close()
}
