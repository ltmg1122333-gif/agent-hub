'use strict'
/** 验证：新会话会清掉磁盘上的对话；切换工作区各自独立 */
const fs = require('fs')
const path = require('path')
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const SESSION = 'D:\\AgentHubData\\workspace\\我的工作区\\.hub\\session.json'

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

  console.log('清空前 session.json 存在:', fs.existsSync(SESSION))
  console.log('清空前消息数:', await ev(`document.querySelectorAll('.msg, .tool, .sys, .route-tag').length`))

  await ev(`window.confirm = () => true; document.querySelector('#btnClear').click()`)
  await sleep(1500)

  console.log('\n清空后消息数:', await ev(`document.querySelectorAll('.msg, .tool, .sys, .route-tag').length`))
  await sleep(2000)
  console.log('清空后 session.json 存在:', fs.existsSync(SESSION))
  if (fs.existsSync(SESSION)) {
    const j = JSON.parse(fs.readFileSync(SESSION, 'utf8'))
    console.log('  文件内容: logs=' + (j.logs || []).length + ' 条, deepseek history=' + (j.agents?.['a-deepseek']?.history || []).length + ' 条')
  }
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })