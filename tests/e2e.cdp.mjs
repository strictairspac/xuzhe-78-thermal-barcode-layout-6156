import assert from 'node:assert/strict'

const BASE = 'http://localhost:18899'
const SLUG = 'xuzhe-78-thermal-barcode-layout'
const STATE_KEY = SLUG + ':workspace:v1'

function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)) }

async function getWsUrl() {
  const resp = await fetch('http://127.0.0.1:9222/json/version')
  const data = await resp.json()
  return data.webSocketDebuggerUrl
}

let msgId = 0
function connect(wsUrl) {
  const ws = new WebSocket(wsUrl)
  const pending = new Map()
  const sessions = new Map()
  ws.onmessage = event => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    }
  }
  return new Promise(resolve => {
    ws.onopen = () => {
      const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
        const id = ++msgId
        pending.set(id, { resolve, reject })
        ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
      })
      resolve({
        send,
        async createTab(url) {
          const { targetId } = await send('Target.createTarget', { url })
          const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
          sessions.set(sessionId, targetId)
          await send('Page.enable', {}, sessionId)
          await send('Runtime.enable', {}, sessionId)
          return sessionId
        },
        close() { ws.close() },
      })
    }
  })
}

async function evalIn(cdp, sessionId, expression, awaitPromise = false) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise,
  }, sessionId)
  if (result.exceptionDetails) {
    const ed = result.exceptionDetails
    throw new Error('页面脚本异常: ' + JSON.stringify({
      text: ed.text,
      value: ed.exception?.value,
      url: ed.url,
      line: ed.lineNumber,
      stack: ed.exception?.description,
    }))
  }
  return result.result.value
}

async function waitFor(cdp, sid, expression, timeout = 4000) {
  const deadline = Date.now() + timeout
  let value
  do {
    value = await evalIn(cdp, sid, expression)
    if (value) return value
    await sleep(50)
  } while (Date.now() < deadline)
  throw new Error('等待条件超时: ' + expression)
}

// 通过原生 setter 改 select 值并派发 change，确保 Vue v-model 收到更新
function setSelect(selector, value) {
  return `(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return 'missing';
    const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set;
    setter.call(el, ${JSON.stringify(value)});
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return el.value;
  })()`
}
function clickButton(text) {
  return `(() => {
    const btn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled);
    if (!btn) return 'missing';
    btn.click();
    return 'clicked';
  })()`
}

// 直接在页面里读取独立签注 key（与应用同源同前缀），核对底层存储
function rawEndorsementCount(runId) {
  return `(() => {
    const prefix = ${JSON.stringify(SLUG + ':endorsement:')} + ${JSON.stringify(runId)} + ':';
    let n = 0
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith(prefix)) n++
    return n
  })()`
}

const minimalRun = {
  id: 'run-e2e-wall-001',
  at: new Date().toISOString(),
  scenario: '墙面索引 A12-03',
  parameters: { dpi: 203 },
  inputs: ['墙面索引 · run-e2e-wall-001'],
  result: {
    headline: '点阵校核', summary: 'E2E 占位结果',
    metrics: [{ label: '窄宽', value: '1 点', detail: '' }],
    findings: [],
    plot: { title: 't', unit: '点', marks: [], variant: 'bars' },
  },
}
const seedState = { items: [], runs: [minimalRun], handoffs: [], role: 'operator', batchSize: 120 }

let passed = 0
const ok = (name, cond) => { assert.ok(cond, name); passed++; console.log('  ✓ ' + name) }

const cdp = await connect(await getWsUrl())
try {
  // 两个标签页 = 同一台机器上复核员的两个窗口，同源共享 localStorage
  const tabA = await cdp.createTab(BASE + '/handoff')
  const tabB = await cdp.createTab(BASE + '/handoff')
  await waitFor(cdp, tabA, `document.readyState === 'complete'`)
  await waitFor(cdp, tabB, `document.readyState === 'complete'`)

  // 在任一窗口写入带一份校样的工作区状态（同源后可访问 localStorage）
  await evalIn(cdp, tabA, `localStorage.setItem(${JSON.stringify(STATE_KEY)}, ${JSON.stringify(JSON.stringify(seedState))})`)

  await cdp.send('Page.navigate', { url: BASE + '/handoff' }, tabA)
  await cdp.send('Page.navigate', { url: BASE + '/handoff' }, tabB)
  await waitFor(cdp, tabA, `document.querySelectorAll('.run-choice').length === 1`)
  await waitFor(cdp, tabB, `document.querySelectorAll('.run-choice').length === 1`)
  console.log('两个窗口都已打开同一份交接凭证')

  // 两个窗口都切到复核员，并各自选择不同的复核员身份
  for (const sid of [tabA, tabB]) {
    ok('切换为复核员身份', await evalIn(cdp, sid, setSelect('.switch-role select', 'reviewer')) === 'reviewer')
  }
  ok('窗口A 选择复核员甲', await evalIn(cdp, tabA, setSelect('.reviewer-pick select', 'reviewer-01')) === 'reviewer-01')
  ok('窗口B 选择复核员乙', await evalIn(cdp, tabB, setSelect('.reviewer-pick select', 'reviewer-02')) === 'reviewer-02')

  console.log('并发签注：A 建议试印一张，B 建议等实扫')
  ok('A 点「建议试印一张」', await evalIn(cdp, tabA, clickButton('建议试印一张')) === 'clicked')
  ok('B 点「建议等实扫」', await evalIn(cdp, tabB, clickButton('建议等实扫')) === 'clicked')

  // 底层独立 key 应是 2 条，互不覆盖
  await waitFor(cdp, tabA, rawEndorsementCount(minimalRun.id) + ' === 2')
  ok('底层存储保留 2 个独立签注 key（无丢失更新）', await evalIn(cdp, tabA, rawEndorsementCount(minimalRun.id)) === 2)

  // 两窗口 UI 都应渲染出两条原签注
  for (const [label, sid] of [['窗口A', tabA], ['窗口B', tabB]]) {
    await waitFor(cdp, sid, `document.querySelectorAll('.endorsement').length === 2`)
    const cards = await evalIn(cdp, sid, `Array.from(document.querySelectorAll('.endorsement')).map(c => ({
      who: c.querySelector('.endorsement-head strong').textContent.trim(),
      note: c.querySelector('.signed-note').textContent.trim(),
    }))`)
    ok(label + ' 能读到两条原签注', cards.length === 2)
    ok(label + ' 同时含甲与乙的署名', cards.some(c => c.who === '复核员甲') && cards.some(c => c.who === '复核员乙'))
    ok(label + ' 两条原文都在（试印/等实扫）', cards.some(c => c.note === '建议试印一张') && cards.some(c => c.note === '建议等实扫'))
  }

  console.log('准印张数：意见不一致 → 今晚 0 张保纸')
  const sheets = await waitFor(cdp, tabA, `document.querySelector('.approval-metric .metric:nth-child(2) strong')?.textContent.trim() || ''`)
  ok('交接页显示今晚准印 0 张', sheets.startsWith('0'))
  ok('批次规模显示 120 份', (await evalIn(cdp, tabA, `document.querySelector('.approval-metric .metric:nth-child(1) strong').textContent.trim()`)) === '120')

  console.log('幂等重试：关窗后甲拿同一句再签，不重复记账，乙的签注保留')
  // 模拟关窗重开：窗口A 重新导航
  await cdp.send('Page.navigate', { url: BASE + '/handoff' }, tabA)
  await waitFor(cdp, tabA, `document.querySelectorAll('.endorsement').length === 2`)
  await evalIn(cdp, tabA, setSelect('.switch-role select', 'reviewer'))
  await evalIn(cdp, tabA, setSelect('.reviewer-pick select', 'reviewer-01'))
  await waitFor(cdp, tabA, `!!Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim()==='建议试印一张' && !b.disabled)`)
  ok('甲重开后用同一句重试', await evalIn(cdp, tabA, clickButton('建议试印一张')) === 'clicked')
  await sleep(150)
  ok('重试后仍是 2 条（名下不重复）', await evalIn(cdp, tabA, rawEndorsementCount(minimalRun.id)) === 2)
  const feedback = await evalIn(cdp, tabA, `document.querySelector('.feedback')?.textContent.trim() || ''`)
  ok('给出未重复记账的提示', feedback.includes('已经提交过'))
  const afterRetry = await evalIn(cdp, tabA, `Array.from(document.querySelectorAll('.endorsement')).map(c => c.querySelector('.endorsement-head strong').textContent.trim())`)
  ok('乙的签注仍在原单上', afterRetry.includes('复核员乙') && afterRetry.includes('复核员甲'))

  console.log('性能：重开页面到能读到两条签注与准印张数（门槛 800ms）')
  await cdp.send('Runtime.evaluate', { expression: `performance.clearMarks?.()` }, tabA)
  const navStart = await evalIn(cdp, tabA, `(() => {
    window.__t0 = performance.now();
    sessionStorage.setItem('__probe', '1');
    return window.__t0;
  })()`)
  await cdp.send('Page.navigate', { url: BASE + '/handoff' }, tabA)
  // 轮询直到两条签注和准印张数都可读
  const readable = await new Promise(resolve => {
    const start = Date.now()
    const poll = async () => {
      const ready = await evalIn(cdp, tabA, `(document.querySelectorAll('.endorsement').length === 2)
        && !!document.querySelector('.approval-metric .metric:nth-child(2) strong')`).catch(() => false)
      if (ready) return resolve(Date.now() - start)
      if (Date.now() - start > 4000) return resolve(-1)
      setTimeout(poll, 16)
    }
    poll()
  })
  ok('重开后成功读到 2 条签注与准印张数', readable >= 0)
  console.log('    重开→可读 端到端耗时约 ' + readable + 'ms（含整页加载，门槛 800ms）')
  ok('端到端读取耗时 < 800ms', readable < 800)

  // 纯数据读取路径（隔离框架/加载开销），与单测口径对照
  const dataReadMs = await evalIn(cdp, tabA, `(() => {
    const prefix = ${JSON.stringify(SLUG + ':endorsement:')};
    const t0 = performance.now();
    let count = 0
    for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i).startsWith(prefix)) count++
    return performance.now() - t0;
  })()`)
  ok('本地存储读取在毫秒级（实测 ' + dataReadMs.toFixed(3) + 'ms）', dataReadMs < 50)

  console.log('\nE2E 全部通过：' + passed + ' 项断言')
} finally {
  cdp.close()
}
