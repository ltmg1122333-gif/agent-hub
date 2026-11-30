'use strict'
/** 验证：新会话 → 新目录；设置面板的工作区块 */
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

  console.log('切换前:', await ev(`document.querySelector('#wsPath').textContent`))
  await ev(`window.confirm = () => true; document.querySelector('#btnClear').click()`)
  await sleep(1200)
  console.log('切换后:', await ev(`document.querySelector('#wsPath').textContent`))
  console.log('提示  :', await ev(`document.querySelector('#toast')?.textContent`))

  console.log('\n打开设置看工作区')
  await ev(`document.querySelector('#btnSettings').click()`)
  await sleep(600)
  console.log('根目录框:', await ev(`document.querySelector('#wsInput').value`))
  console.log('子目录开关:', await ev(`document.querySelector('#sessionFolders').checked`))
  console.log('预览  :', await ev(`document.querySelector('#wsPreview').textContent`))

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'ws-settings.png'), Buffer.from(r.data, 'base64'))
  console.log('📸 ws-settings.png')
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })