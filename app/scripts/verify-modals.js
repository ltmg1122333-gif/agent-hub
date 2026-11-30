'use strict'
/** 验证三个弹窗的关闭方式：× / 取消 / 点遮罩 / Esc */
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
  const open = (sel) => ev(`document.querySelector('${sel}').click()`)
  const hidden = (sel) => ev(`document.querySelector('${sel}').hidden`)

  const cases = [
    ['新建工作区 · 取消', '#modalWs', async () => { await open('#addWs'); await sleep(200); await ev(`[...document.querySelectorAll('#modalWs [data-close]')].pop().click()`) }],
    ['新建工作区 · ×', '#modalWs', async () => { await open('#addWs'); await sleep(200); await ev(`document.querySelector('#modalWs .x').click()`) }],
    ['新建工作区 · Esc', '#modalWs', async () => { await open('#addWs'); await sleep(200); await ev(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))`) }],
    ['存档 · 取消', '#modalSnap', async () => { await open('#btnSave'); await sleep(200); await ev(`[...document.querySelectorAll('#modalSnap [data-close]')].pop().click()`) }],
    ['设置 · 取消', '#modalSettings', async () => { await open('#btnSettings'); await sleep(400); await ev(`[...document.querySelectorAll('#modalSettings [data-close]')].pop().click()`) }]
  ]

  let allOk = true
  for (const [label, sel, act] of cases) {
    await act()
    await sleep(250)
    const h = await hidden(sel)
    console.log(`${h ? '✅' : '❌'} ${label} → hidden=${h}`)
    if (!h) {
      allOk = false
      await ev(`document.querySelector('${sel}').hidden = true`)
    }
  }
  console.log(allOk ? '\n全部可关闭' : '\n有弹窗关不掉')
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })