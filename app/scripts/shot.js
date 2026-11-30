'use strict'
/** 连上应用截个图，顺便报告成员与配置是否正常 */
const fs = require('fs')
const path = require('path')
const OUT = path.join(__dirname, '..', '..', 'shots')
fs.mkdirSync(OUT, { recursive: true })

;(async () => {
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
  const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value

  console.log('成员  :', await ev(`[...document.querySelectorAll('#memberList .member .nm')].map(n => n.textContent)`))
  console.log('状态  :', await ev(`[...document.querySelectorAll('#memberList .member .st')].map(n => n.textContent)`))
  console.log('目标  :', await ev(`[...document.querySelectorAll('#targets .chip')].map(c => c.textContent.trim())`))
  console.log('工作区:', await ev(`document.querySelector('#wsPath').textContent`))
  console.log('消息数:', await ev(`document.querySelectorAll('.msg, .tool, .sys, .route-tag').length`))
  console.log('最后一条:', await ev(`(() => { const a = document.querySelectorAll('.msg .body'); return a.length ? a[a.length-1].textContent.replace(/\\s+/g,' ').slice(0,80) : '(空)' })()`))

  await ev(`(() => { const w = document.querySelector('#chatWrap'); if (w) w.scrollTop = w.scrollHeight; return true })()`)
  await new Promise(r => setTimeout(r, 400))

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'final.png'), Buffer.from(r.data, 'base64'))
  console.log('📸 final.png')
  ws.close()
})()