'use strict'
/** 验证：切走再切回，对话记忆和消息都恢复 */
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
  const clickWs = async (name) => {
    await ev(`[...document.querySelectorAll('#wsList .ws-item')].find(e=>e.querySelector('.nm').textContent===${JSON.stringify(name)})?.click()`)
    await sleep(1100)
  }

  console.log('① 切到「三创杯」并派活')
  await clickWs('三创杯')
  await ev(`(() => {
    [...document.querySelectorAll('#targets .chip')].forEach(c => {
      const want = c.dataset.t === 'a-deepseek'
      if (want !== c.classList.contains('on')) c.click()
    })
    const i = document.querySelector('#input')
    i.value = '在这个工作区建一个 note.txt，写「三创杯的产物」。一步完成。'
    i.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  for (let k = 0; k < 40; k++) {
    await sleep(1500)
    const busy = await ev(`[...document.querySelectorAll('#memberList .member .st')].some(s => !s.textContent.includes('空闲'))`)
    if (!busy) break
  }
  const msgsA = await ev(`document.querySelectorAll('.msg, .tool, .sys').length`)
  console.log('   三创杯 消息数:', msgsA)

  console.log('② 切到「短任务」')
  await clickWs('短任务')
  const msgsB = await ev(`document.querySelectorAll('.msg, .tool, .sys').length`)
  console.log('   短任务 消息数:', msgsB, '工作区:', await ev(`document.querySelector('#wsPath').title`))

  console.log('③ 切回「三创杯」')
  await clickWs('三创杯')
  const msgsC = await ev(`document.querySelectorAll('.msg, .tool, .sys').length`)
  console.log('   三创杯 消息数:', msgsC, '工作区:', await ev(`document.querySelector('#wsPath').title`))

  const r = await send('Page.captureScreenshot', { format: 'png' })
  fs.writeFileSync(path.join(OUT, 'ws-switch.png'), Buffer.from(r.data, 'base64'))
  console.log('   📸 ws-switch.png')

  console.log('\n结论: 恢复对话 ' + (msgsC >= msgsA && msgsC > 0 ? '✅' : '❌'))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })