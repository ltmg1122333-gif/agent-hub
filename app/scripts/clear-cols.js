'use strict'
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
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); p.resolve(m.result) }
  }
  const send = (method, params = {}) => new Promise(res => {
    const i = ++id; pending.set(i, { resolve: res }); ws.send(JSON.stringify({ id: i, method, params }))
  })
  const ev = async (x) => {
    const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true })
    return r.result?.value
  }

  await ev(`localStorage.removeItem('hub-col-left'); localStorage.removeItem('hub-col-right'); location.reload()`)
  await sleep(3500)
  console.log(await ev(`JSON.stringify({
    left: Math.round(document.querySelector('#members').getBoundingClientRect().width),
    right: Math.round(document.querySelector('#status').getBoundingClientRect().width),
    resetHidden: document.querySelector('#btnResetCols').hidden
  })`))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })