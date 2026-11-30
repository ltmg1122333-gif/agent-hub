'use strict'
/** 验证：新建工作区 → 切换 → 产物落在对应目录 */
const fs = require('fs')
const path = require('path')
const OUT = path.join(__dirname, '..', '..', 'shots')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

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
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || '').split('\n')[0])
    return r.result?.value
  }
  const shot = async (n) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('   📸', n)
  }

  const mk = async (name) => {
    await ev(`document.querySelector('#addWs').click()`)
    await sleep(400)
    await ev(`(() => {
      document.querySelector('#wsName').value = ${JSON.stringify(name)}
      document.querySelector('#doCreateWs').click()
      return true
    })()`)
    await sleep(900)
  }

  console.log('初始:', await ev(`[...document.querySelectorAll('#wsList .ws-item .nm')].map(n=>n.textContent)`))
  await mk('三创杯')
  await mk('短任务')
  console.log('之后:', await ev(`[...document.querySelectorAll('#wsList .ws-item .nm')].map(n=>n.textContent)`))
  console.log('当前:', await ev(`document.querySelector('#wsPath').textContent`))
  console.log('路径:', await ev(`document.querySelector('#wsPath').title`))

  // 切回「我的工作区」
  await ev(`[...document.querySelectorAll('#wsList .ws-item')].find(e=>e.textContent.includes('我的工作区'))?.click()`)
  await sleep(1000)
  console.log('切回:', await ev(`document.querySelector('#wsPath').textContent`), '|', await ev(`document.querySelector('#wsPath').title`))

  await shot('ws-list.png')
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })