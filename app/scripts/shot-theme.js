'use strict'
/** 切到白天并截一张带消息的完整界面；再切回夜晚截一张对照 */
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

  const setTheme = async (t) => {
    await ev(`document.documentElement.dataset.theme = '${t}'; document.querySelector('#btnTheme').textContent = '${t === 'light' ? '夜晚' : '白天'}'; true`)
    await sleep(500)
  }

  await setTheme('light')
  await shot('theme-light-chat.png')
  await setTheme('dark')
  await shot('theme-dark-chat.png')
  console.log('done')
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })