'use strict'
/**
 * 用 CDP 驱动 UI 跑一遍完整流程，并逐步截图。
 * 前置：应用以 --remote-debugging-port=9222 启动，mock-server 在 8787 运行。
 *
 *   node scripts/ui-drive.js
 */
const fs = require('fs')
const path = require('path')

const OUT = path.join(__dirname, '..', '..', 'shots')
fs.mkdirSync(OUT, { recursive: true })

const sleep = (ms) => new Promise(r => setTimeout(r, ms))

async function main() {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
  const page = list.find(t => t.type === 'page' && /index\.html/.test(t.url))
  if (!page) throw new Error('找不到页面')

  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })

  let id = 0
  const pending = new Map()
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data)
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id)
      pending.delete(msg.id)
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result)
    }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id
    pending.set(mid, { resolve, reject })
    ws.send(JSON.stringify({ id: mid, method, params }))
  })

  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'JS error')
    return r.result?.value
  }
  const shot = async (name) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, name), Buffer.from(r.data, 'base64'))
    console.log('   📸', name)
  }

  console.log('① 配置 API 通道')
  await evaluate(`(() => {
    document.querySelector('#btnSettings').click()
    const it = document.querySelector('#provList .item')
    it.querySelector('.p-name').value = '本地 Mock'
    it.querySelector('.p-url').value = 'http://127.0.0.1:8787/v1'
    it.querySelector('.p-key').value = 'mock-key'
    it.querySelector('.p-models').value = 'mock-model'
    document.querySelectorAll('#agentList .a-model').forEach(i => i.value = 'mock-model')
    return !!document.querySelector('#saveSettings')
  })()`)
  await sleep(300)
  await shot('ui-01-settings.png')

  await evaluate(`document.querySelector('#saveSettings').click()`)
  await sleep(600)
  console.log('   设置已保存')

  console.log('② 派活给小蓝')
  await evaluate(`(() => {
    const chip = document.querySelector('.chip[data-t="a-blue"]')
    if (chip && !chip.classList.contains('on')) chip.click()
    const input = document.querySelector('#input')
    input.value = '帮我整理一份这周的工作计划，落到文件里'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return 'sent'
  })()`)

  await sleep(500)
  console.log('③ 趁它干活插话')
  await evaluate(`(() => {
    const input = document.querySelector('#input')
    input.value = '别用 notes 目录，直接放根目录'
    input.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return 'interrupted'
  })()`)

  await sleep(1800)
  await shot('ui-02-checkpoint.png')
  const cp = await evaluate(`document.querySelectorAll('.card.checkpoint').length`)
  console.log('   检查点卡片数量:', cp)

  console.log('④ 点「继续，按新要求做」')
  await evaluate(`(() => {
    const b = document.querySelector('.card.checkpoint [data-act="continue"]')
    if (b) b.click()
    return !!b
  })()`)

  await sleep(4200)
  await shot('ui-03-running.png')

  await sleep(1500)
  await shot('ui-04-decision.png')
  const dc = await evaluate(`document.querySelectorAll('.card.decision').length`)
  console.log('   决策点卡片数量:', dc)

  console.log('⑤ 在决策点选择')
  await evaluate(`(() => {
    const b = document.querySelector('.card.decision [data-opt]')
    if (b) b.click()
    return !!b
  })()`)

  await sleep(2600)
  await shot('ui-05-done.png')

  const summary = await evaluate(`(() => ({
    msgs: document.querySelectorAll('.msg.agent').length,
    tools: document.querySelectorAll('.tool').length,
    checkpoints: document.querySelectorAll('.card.checkpoint').length,
    decisions: document.querySelectorAll('.card.decision').length,
    lastText: (document.querySelectorAll('.msg.agent .body')[document.querySelectorAll('.msg.agent .body').length-1]||{}).textContent || ''
  }))()`)
  console.log('\n=== 汇总 ===')
  console.log(summary)

  ws.close()
}

main().catch(err => { console.error('失败:', err.message); process.exit(1) })