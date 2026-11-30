'use strict'
/** 让「千问」做一件真活：联网检索 + 写文件。观察它的完整过程。 */
const fs = require('fs')
const path = require('path')
const OUT = path.join(__dirname, '..', '..', 'shots')
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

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
  const shot = async (n) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('   📸', n)
  }

  console.log('成员:', await ev(`[...document.querySelectorAll('#targets .chip')].map(c=>c.textContent.trim())`))

  await ev(`(() => {
    [...document.querySelectorAll('#targets .chip')].forEach(c => {
      const want = c.dataset.t === 'a-qwen'
      if (want !== c.classList.contains('on')) c.click()
    })
    const input = document.querySelector('#input')
    input.value = '最近有什么值得关注的 AI 新闻？搜一条最具体的，把「标题 + 一句摘要 + 来源 + 日期」写进 news.md，然后告诉我你查到的是什么。'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)
  console.log('已派活，等它干活…\n')

  const t0 = Date.now()
  let lastLog = 0
  while (Date.now() - t0 < 120000) {
    await sleep(1000)
    // 自动放行卡片
    await ev(`(() => {
      document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())
      document.querySelectorAll('.card.decision .card-b [data-opt]').forEach(b => b.click())
      return true
    })()`)

    const st = await ev(`(() => ({
      status: [...document.querySelectorAll('#memberList .member')].map(m => m.querySelector('.nm').textContent + ':' + m.querySelector('.st').textContent),
      tools: [...document.querySelectorAll('.tool .tl')].map(t => t.textContent.replace(/\\s+/g,' ').trim()),
      chatpoints: document.querySelectorAll('.card.checkpoint').length,
      decisions: document.querySelectorAll('.card.decision').length,
      lastMsg: (() => { const a = document.querySelectorAll('.msg.agent .body'); return a.length ? a[a.length-1].textContent.slice(0,120) : '' })()
    }))()`)

    if (Date.now() - lastLog > 8000) {
      console.log(`[${Math.round((Date.now() - t0) / 1000)}s]`, JSON.stringify(st.status), '| 工具:', st.tools.length)
      if (st.tools.length) console.log('     ', st.tools.join(' || '))
      lastLog = Date.now()
    }

    if (st.status.every(s => s.endsWith('空闲'))) break
  }

  await shot('qwen-01.png')
  const out = await ev(`(() => ({
    tools: [...document.querySelectorAll('.tool .tl')].map(t => t.textContent.replace(/\\s+/g,' ').trim()),
    last: (() => { const a = document.querySelectorAll('.msg.agent .body'); return a.length ? a[a.length-1].textContent : '' })()
  }))()`)
  console.log('\n=== 工具调用 ===')
  out.tools.forEach(t => console.log(' •', t))
  console.log('\n=== 最后回复 ===\n' + out.last.slice(0, 900))
  ws.close()
}
main().catch(e => { console.error('失败:', e.message); process.exit(1) })