'use strict'
/** 验证左右栏拖拽 + 复位 */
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
  const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1, ...extra })

  const widths = () => ev(`(() => {
    const m = document.querySelector('#members').getBoundingClientRect().width
    const s = document.querySelector('#status').getBoundingClientRect().width
    const r = document.querySelector('#btnResetCols').hidden
    return { left: Math.round(m), right: Math.round(s), resetHidden: r }
  })()`)

  console.log('① 初始:', await widths())

  // 左手柄位置
  const leftHandle = await ev(`(() => { const el = document.querySelector('.resizer[data-side="left"]'); const r = el.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + 300 } })()`)
  console.log('   左手柄:', leftHandle)

  console.log('\n② 把左栏拖宽 100px')
  await mouse('mousePressed', leftHandle.x, leftHandle.y)
  await sleep(120)
  await mouse('mouseMoved', leftHandle.x + 50, leftHandle.y)
  await sleep(80)
  await mouse('mouseMoved', leftHandle.x + 100, leftHandle.y)
  await sleep(80)
  await mouse('mouseReleased', leftHandle.x + 100, leftHandle.y, { button: 'left' })
  await sleep(500)
  console.log('   拖后:', await widths())

  console.log('\n③ 把右栏拖窄 40px')
  const rightHandle = await ev(`(() => { const el = document.querySelector('.resizer[data-side="right"]'); const r = el.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + 300 } })()`)
  await mouse('mousePressed', rightHandle.x, rightHandle.y)
  await sleep(120)
  await mouse('mouseMoved', rightHandle.x + 20, rightHandle.y)
  await sleep(80)
  await mouse('mouseMoved', rightHandle.x + 40, rightHandle.y)
  await sleep(80)
  await mouse('mouseReleased', rightHandle.x + 40, rightHandle.y, { button: 'left' })
  await sleep(500)
  console.log('   拖后:', await widths())

  console.log('\n④ 检查 localStorage 和复位按钮')
  console.log('   localStorage:', await ev(`({ left: localStorage.getItem('hub-col-left'), right: localStorage.getItem('hub-col-right') })`))

  console.log('\n⑤ 点复位')
  await ev(`document.querySelector('#btnResetCols').click()`)
  await sleep(500)
  console.log('   复位后:', await widths())
  console.log('   localStorage:', await ev(`({ left: localStorage.getItem('hub-col-left'), right: localStorage.getItem('hub-col-right') })`))

  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })