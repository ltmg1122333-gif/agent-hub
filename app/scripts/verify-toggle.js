'use strict'
const fs = require('fs')
const path = require('path')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const OUT = path.join(__dirname, '..', '..', 'shots')
const CFG = path.join(process.env.APPDATA, 'AgentHub', 'config.json')

function readCfg() {
  let raw = fs.readFileSync(CFG, 'utf8')
  if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1)
  return JSON.parse(raw)
}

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
  const state = () => ev(`(() => { const b = document.querySelector('#btnComputer'); return { on: b.classList.contains('on'), text: b.textContent.trim() } })()`)

  console.log('① 初始:', await state(), '配置:', readCfg().computerUse)

  console.log('\n② 点一下（关掉）')
  await ev(`window.confirm = () => true; document.querySelector('#btnComputer').click()`)
  await sleep(1200)
  console.log('   界面:', await state(), '配置:', readCfg().computerUse)

  console.log('\n③ 再点一下（打开，会弹确认）')
  await ev(`document.querySelector('#btnComputer').click()`)
  await sleep(1200)
  console.log('   界面:', await state(), '配置:', readCfg().computerUse)

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'computer-toggle.png'), Buffer.from(r.data, 'base64'))
  console.log('📸 computer-toggle.png')

  // 留成开启状态不打扰用户——改成关闭，交给他自己决定
  await ev(`document.querySelector('#btnComputer').click()`)
  await sleep(900)
  console.log('\n④ 收尾:', await state(), '配置:', readCfg().computerUse)
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })