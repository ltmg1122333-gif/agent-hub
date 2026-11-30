'use strict'
/** 验证「接力」模式 + 清空会话 */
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS error')
    return r.result?.value
  }
  const shot = async (n) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('   📸', n)
  }

  await ev(`window.confirm = () => true`)
  await ev(`document.querySelector('#btnClear').click()`)
  await sleep(700)

  console.log('① 两个成员 + 接力模式')
  await ev(`(() => {
    document.querySelectorAll('#targets .chip').forEach(c => { if (!c.classList.contains('on')) c.click() })
    const sel = document.querySelector('#mode')
    sel.value = 'chain'
    sel.dispatchEvent(new Event('change'))
    const input = document.querySelector('#input')
    input.value = '出一份本周计划'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return sel.value
  })()`)
  console.log('   模式 =', await ev(`document.querySelector('#mode').value`))

  // 自动放行所有卡片，让它一路跑完
  for (let i = 0; i < 45; i++) {
    await sleep(600)
    await ev(`(() => {
      document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())
      document.querySelectorAll('.card.decision .card-b [data-opt]').forEach(b => b.click())
      return true
    })()`)
  }

  await shot('chain-01.png')
  const s = await ev(`(() => ({
    handoff: document.querySelectorAll('.handoff').length,
    checkpoints: document.querySelectorAll('.card.checkpoint').length,
    decisions: document.querySelectorAll('.card.decision').length,
    tools: document.querySelectorAll('.tool').length,
    busy: [...document.querySelectorAll('#targets .chip')].length
  }))()`)
  console.log('汇总:', s)

  console.log('② 清空')
  await ev(`document.querySelector('#btnClear').click()`)
  await sleep(800)
  await shot('chain-02-cleared.png')
  console.log('清空后消息数:', await ev(`document.querySelectorAll('.msg').length`))

  ws.close()
}
main().catch(e => { console.error('失败:', e.message); process.exit(1) })