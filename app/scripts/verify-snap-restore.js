'use strict'
/** 验证：历史列表 + 回滚文件 */
const fs = require('fs')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const MEMO = 'D:\\AgentHubData\\workspace\\我的工作区\\memo.txt'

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

  await ev(`window.confirm = () => true`)
  await sleep(300)

  console.log('历史项:', await ev(`[...document.querySelectorAll('#snapList .member')].map(e => e.textContent.trim())`))
  console.log('回滚前 memo.txt:', fs.readFileSync(MEMO, 'utf8').trim())

  // 点最后一项（初始状态）的回滚按钮
  const clicked = await ev(`(() => {
    const items = [...document.querySelectorAll('#snapList .member')]
    if (!items.length) return 'no-items'
    const last = items[items.length - 1]
    const btn = last.querySelector('[data-restore]')
    if (!btn) return 'no-btn'
    btn.click()
    return last.textContent.trim()
  })()`)
  console.log('点了回滚:', clicked)

  await sleep(2500)
  console.log('回滚后 memo.txt:', fs.readFileSync(MEMO, 'utf8').trim())
  console.log('回滚后历史:', await ev(`[...document.querySelectorAll('#snapList .member')].map(e => e.textContent.trim())`))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })