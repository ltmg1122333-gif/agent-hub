'use strict'
/** 接力实测：千问 → DeepSeek，看交接包是否失真 */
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
  const ev = async (x) => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || '').split('\n')[0])
    return r.result?.value
  }

  console.log('重置会话')
  await ev(`window.confirm = () => true; document.querySelector('#btnClear').click()`)
  await sleep(800)

  console.log('装配：千问 → DeepSeek（接力）')
  await ev(`(() => {
    [...document.querySelectorAll('#targets .chip')].forEach(c => {
      if (!c.classList.contains('on')) c.click()
    })
    const sel = document.querySelector('#mode')
    sel.value = 'chain'
    sel.dispatchEvent(new Event('change'))
    const i = document.querySelector('#input')
    i.value = '做一份「今日 AI 新闻」的网页：先查一条今天真实的 AI 新闻，再做成一个好看的深色卡片页，存成 news.html。'
    i.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  const t0 = Date.now()
  let last = 0
  while (Date.now() - t0 < 420000) {
    await sleep(1500)
    await ev(`(() => {
      document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())
      document.querySelectorAll('.card.decision .card-b [data-opt]').forEach(b => b.click())
      return true
    })()`)
    const st = await ev(`(() => ({
      busy: [...document.querySelectorAll('#memberList .member')].filter(m => !m.querySelector('.st').textContent.includes('空闲')).length,
      tools: document.querySelectorAll('.tool').length,
      handoffs: document.querySelectorAll('.handoff').length,
      done: [...document.querySelectorAll('.sys')].some(s => s.textContent.includes('链条完成'))
    }))()`)
    if (Date.now() - last > 15000) {
      console.log(`[${Math.round((Date.now() - t0) / 1000)}s] 工具 ${st.tools} | 忙碌 ${st.busy}`)
      last = Date.now()
    }
    if (st.done) break
  }

  const dump = await ev(`(() => {
    const out = []
    document.querySelectorAll('#chat > *').forEach(el => {
      if (el.classList.contains('msg')) {
        const who = el.querySelector('.who')?.textContent || '?'
        const body = el.querySelector('.body')?.textContent || ''
        if (body.trim()) out.push('[' + who + '] ' + body.replace(/\\s+/g,' ').slice(0, 180))
      } else if (el.classList.contains('tool')) {
        out.push('  · ' + el.querySelector('.tl')?.textContent.replace(/\\s+/g,' ').trim())
      } else if (el.classList.contains('handoff')) {
        out.push('  🔗 ' + el.textContent.replace(/\\s+/g,' ').trim())
      } else if (el.classList.contains('sys')) {
        out.push('  — ' + el.textContent.trim().slice(0, 100))
      }
    })
    return out
  })()`)

  console.log('\n══════ 对话流水 ══════')
  dump.forEach(l => console.log(l))

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'chain-real.png'), Buffer.from(r.data, 'base64'))
  console.log('\n📸 chain-real.png')
  ws.close()
}
main().catch(e => { console.error('失败:', e.message); process.exit(1) })