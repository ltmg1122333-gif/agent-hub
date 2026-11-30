'use strict'
/** 关键验证：真实模型干活时插话，检查点能不能拦住它 */
const fs = require('fs')
const path = require('path')
const OUT = path.join(__dirname, '..', '..', 'shots')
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

  console.log('① 派一个需要多轮工具的任务')
  await ev(`(() => {
    const input = document.querySelector('#input')
    input.value = '读一下 news.md，然后基于这条新闻做一个 HTML 卡片页面 news.html，样式要好看，带标题、摘要、来源。'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  console.log('② 3 秒后插话：改成深色主题')
  await sleep(3000)
  await ev(`(() => {
    const input = document.querySelector('#input')
    input.value = '等等，改用深色主题，字号大一点，别用纯白背景'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  console.log('③ 等检查点拦停…')
  let stopped = false
  for (let i = 0; i < 60; i++) {
    await sleep(1000)
    const cp = await ev(`document.querySelectorAll('.card.checkpoint').length`)
    const dec = await ev(`document.querySelectorAll('.card.decision').length`)
    if (cp > 0) { stopped = true; console.log(`   ✓ ${i + 1}s 触发检查点`); break }
    if (dec > 0) { console.log(`   ${i + 1}s 触发决策点（先放行）`); await ev(`document.querySelector('.card.decision .card-b [data-opt]')?.click()`); }
  }

  await shot('qwen-interrupt-01.png')

  if (!stopped) {
    console.log('   ✗ 没等到检查点')
    ws.close(); return
  }

  const detail = await ev(`(() => {
    const c = document.querySelector('.card.checkpoint')
    return {
      head: c.querySelector('.card-h').textContent.trim(),
      pending: c.querySelector('.card-b .v:nth-of-type(2)')?.textContent || '',
      progress: c.querySelector('.card-b .v')?.textContent || ''
    }
  })()`)
  console.log('   卡片:', JSON.stringify(detail, null, 0))

  console.log('④ 点「继续，按新要求做」')
  await ev(`document.querySelector('.card.checkpoint [data-act="continue"]').click()`)

  for (let i = 0; i < 90; i++) {
    await sleep(1000)
    await ev(`document.querySelectorAll('.card.decision .card-b [data-opt]').forEach(b => b.click())`)
    const busy = await ev(`[...document.querySelectorAll('#memberList .member .st')].some(s => !s.textContent.includes('空闲'))`)
    if (!busy) break
  }

  await shot('qwen-interrupt-02.png')
  const final = await ev(`(() => ({
    tools: [...document.querySelectorAll('.tool .tl')].map(t => t.textContent.replace(/\\s+/g,' ').trim()),
    last: (() => { const a = document.querySelectorAll('.msg.agent .body'); return a.length ? a[a.length-1].textContent : '' })()
  }))()`)
  console.log('\n=== 工具链 ===')
  final.tools.forEach(t => console.log(' •', t))
  console.log('\n=== 最终回复 ===\n' + final.last.slice(0, 600))
  ws.close()
}
main().catch(e => { console.error('失败:', e.message); process.exit(1) })