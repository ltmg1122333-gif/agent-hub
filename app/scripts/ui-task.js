'use strict'
/**
 * 通用：给指定成员派活并跟到底。
 *   node scripts/ui-task.js <agentId> "<任务>"
 */
const fs = require('fs')
const path = require('path')
const OUT = path.join(__dirname, '..', '..', 'shots')
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const AGENT = process.argv[2]
const TASK = process.argv[3]

async function main() {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
  const page = list.find(t => t.type === 'page' && /index\.html/.test(t.url))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params }))
  })
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || '').split('\n')[0])
    return r.result?.value
  }

  console.log('成员:', await ev(`[...document.querySelectorAll('#targets .chip')].map(c => c.dataset.t + '=' + c.textContent.trim())`))

  await ev(`(() => {
    [...document.querySelectorAll('#targets .chip')].forEach(c => {
      const want = c.dataset.t === '${AGENT}'
      if (want !== c.classList.contains('on')) c.click()
    })
    const i = document.querySelector('#input')
    i.value = ${JSON.stringify(TASK)}
    i.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  const t0 = Date.now()
  let last = 0
  while (Date.now() - t0 < 150000) {
    await sleep(1200)
    await ev(`(() => {
      document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())
      document.querySelectorAll('.card.decision .card-b [data-opt]').forEach(b => b.click())
      document.querySelectorAll('.card.confirm .card-b [data-allow="1"]').forEach(b => b.click())
      return true
    })()`)
    const st = await ev(`(() => ({
      busy: [...document.querySelectorAll('#memberList .member')].filter(m => !m.querySelector('.st').textContent.includes('空闲')).length,
      tools: [...document.querySelectorAll('.tool .tl')].map(t => t.textContent.replace(/\\s+/g,' ').trim()),
      sys: [...document.querySelectorAll('.sys')].map(s => s.textContent.trim())
    }))()`)
    if (Date.now() - last > 10000) { console.log(`[${Math.round((Date.now()-t0)/1000)}s] 工具 ${st.tools.length}`); last = Date.now() }
    if (!st.busy) break
  }

  const out = await ev(`(() => ({
    tools: [...document.querySelectorAll('.tool .tl')].map(t => t.textContent.replace(/\\s+/g,' ').trim()),
    sys: [...document.querySelectorAll('.sys')].map(s => s.textContent.trim()).slice(-6),
    last: (() => { const a = document.querySelectorAll('.msg.agent .body'); return a.length ? a[a.length-1].textContent : '' })()
  }))()`)

  console.log('\n=== 工具链 ===')
  out.tools.forEach(t => console.log(' •', t))
  console.log('\n=== 系统提示 ===')
  out.sys.forEach(s => console.log(' ·', s))
  console.log('\n=== 最终回复 ===\n' + out.last.slice(0, 800))

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, `task-${AGENT}.png`), Buffer.from(r.data, 'base64'))
  console.log('\n📸 task-' + AGENT + '.png')
  ws.close()
}
main().catch(e => { console.error('失败:', e.message); process.exit(1) })