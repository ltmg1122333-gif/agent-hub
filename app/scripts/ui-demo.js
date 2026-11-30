'use strict'
/**
 * 用内置演示模式跑一遍，验证「零配置开箱可用」。
 * 前置：应用以 --remote-debugging-port=9222 启动
 */
const fs = require('fs')
const path = require('path')

const OUT = path.join(__dirname, '..', '..', 'shots')
fs.mkdirSync(OUT, { recursive: true })
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function main() {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
  const page = list.find(t => t.type === 'page' && /index\.html/.test(t.url))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })

  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id)
      m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result)
    }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject })
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS error')
    return r.result?.value
  }
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'))
    console.log('   📸', name)
  }

  const who = await ev(`[...document.querySelectorAll('#targets .chip')].map(c => c.textContent.trim())`)
  console.log('成员:', who)

  console.log('① 选中小蓝，派任务')
  await ev(`(() => {
    [...document.querySelectorAll('#targets .chip')].forEach(c => {
      const want = c.dataset.t === 'a-blue'
      if (want !== c.classList.contains('on')) c.click()
    })
    const input = document.querySelector('#input')
    input.value = '帮我整理一份本周工作计划，写到文件里'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return document.querySelector('#send').disabled
  })()`)

  await sleep(550)
  console.log('② 它还没干完，插话')
  await ev(`(() => {
    const input = document.querySelector('#input')
    input.value = '别放 notes 目录，直接放根目录'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return 'ok'
  })()`)

  await sleep(1700)
  await shot('demo-01-checkpoint.png')

  console.log('③ 继续')
  await ev(`document.querySelector('.card.checkpoint [data-act="continue"]').click()`)

  await sleep(4200)
  await shot('demo-02-decision.png')
  await ev(`(() => {
    const b = document.querySelector('.card.decision [data-opt]')
    if (b) b.click(); return !!b
  })()`)

  await sleep(2800)
  await shot('demo-03-done.png')

  const s = await ev(`(() => ({
    checkpoints: document.querySelectorAll('.card.checkpoint').length,
    decisions: document.querySelectorAll('.card.decision').length,
    tools: document.querySelectorAll('.tool').length,
    tail: (document.querySelectorAll('.msg.agent .body')).length
  }))()`)
  console.log('\n汇总:', s)
  ws.close()
}

main().catch(e => { console.error('失败:', e.message); process.exit(1) })