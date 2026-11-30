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

  console.log('点开开关…')
  await ev(`document.querySelector('#btnComputer').click()`)
  await sleep(900)

  const shown = await ev(`!document.querySelector('#modalRisk').hidden`)
  console.log('风险弹窗显示:', shown)
  console.log('按钮文案:', await ev(`document.querySelector('#doEnableComputer').textContent`))

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'risk-modal.png'), Buffer.from(r.data, 'base64'))
  console.log('📸 risk-modal.png')

  console.log('\n点「取消」关掉，保持关闭状态')
  await ev(`document.querySelector('#modalRisk [data-close]').click()`)
  await sleep(500)
  console.log('弹窗已关:', await ev(`document.querySelector('#modalRisk').hidden`))
  console.log('开关仍是关:', await ev(`!document.querySelector('#btnComputer').classList.contains('on')`))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })