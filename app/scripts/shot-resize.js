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
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params }))
  })
  const ev = async (x) => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })
    return r.result?.value
  }
  const mouse = (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })

  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'))
    console.log('  📸', name)
  }

  // 左栏拖宽 90，右栏拖窄 30
  const lh = await ev(`(() => { const r = document.querySelector('.resizer[data-side="left"]').getBoundingClientRect(); return { x: r.left + 3, y: r.top + 300 } })()`)
  await mouse('mousePressed', lh.x, lh.y); await sleep(100)
  await mouse('mouseMoved', lh.x + 90, lh.y); await sleep(80)
  await mouse('mouseReleased', lh.x + 90, lh.y); await sleep(300)

  const rh = await ev(`(() => { const r = document.querySelector('.resizer[data-side="right"]').getBoundingClientRect(); return { x: r.left + 3, y: r.top + 300 } })()`)
  await mouse('mousePressed', rh.x, rh.y); await sleep(100)
  await mouse('mouseMoved', rh.x + 30, rh.y); await sleep(80)
  await mouse('mouseReleased', rh.x + 30, rh.y); await sleep(400)

  await shot('resize-after.png')
  console.log('当前:', await ev(`({ left: Math.round(document.querySelector('#members').getBoundingClientRect().width), right: Math.round(document.querySelector('#status').getBoundingClientRect().width) })`))

  // 复位，保持干净状态给用户
  await ev(`document.querySelector('#btnResetCols').click()`)
  await sleep(400)
  console.log('已复位:', await ev(`({ left: Math.round(document.querySelector('#members').getBoundingClientRect().width), right: Math.round(document.querySelector('#status').getBoundingClientRect().width) })`))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })