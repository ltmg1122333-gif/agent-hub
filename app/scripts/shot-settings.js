'use strict'
const fs = require('fs')
const path = require('path')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const OUT = path.join(__dirname, '..', '..', 'shots')

;(async () => {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
  const page = list.find(t => t.type === 'page' && /index\.html/.test(t.url))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); p.resolve(m.result) }
  }
  const send = (method, params = {}) => new Promise(res => {
    const i = ++id; pending.set(i, { resolve: res }); ws.send(JSON.stringify({ id: i, method, params }))
  })
  const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })).result?.value

  await ev(`document.querySelector('#btnSettings').click()`)
  await sleep(1200)
  // 滚到高级那一段
  await ev(`(() => { const el = document.querySelector('#computerUse'); if (el) el.closest('.row').scrollIntoView({ block: 'center' }); return true })()`)
  await sleep(600)
  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'settings-computer.png'), Buffer.from(r.data, 'base64'))
  console.log('📸 settings-computer.png')
  console.log('开关状态:', await ev(`document.querySelector('#computerUse')?.checked`))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })