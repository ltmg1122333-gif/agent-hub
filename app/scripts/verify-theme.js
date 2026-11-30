'use strict'
/** 主题切换验证：切到白天 → 截图；切回夜晚 → 截图；检查状态是否恢复 */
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
  const shot = async (n) => {
    const r = await send('Page.captureScreenshot', { format: 'png' })
    fs.writeFileSync(path.join(OUT, n), Buffer.from(r.data, 'base64')); console.log('   📸', n)
  }

  console.log('当前主题:', await ev(`document.documentElement.dataset.theme`))
  console.log('按钮内容:', await ev(`document.querySelector('#btnTheme').textContent`))

  console.log('\n① 切到白天')
  await ev(`document.querySelector('#btnTheme').click()`)
  await sleep(600)
  console.log('   data-theme =', await ev(`document.documentElement.dataset.theme`))
  console.log('   按钮 =', await ev(`document.querySelector('#btnTheme').textContent`))
  console.log('   body 背景 =', await ev(`getComputedStyle(document.body).backgroundColor`))
  console.log('   文字颜色 =', await ev(`getComputedStyle(document.body).color`))
  await shot('theme-light.png')

  console.log('\n② 打开设置看看白天下表单还行不行')
  await ev(`document.querySelector('#btnSettings').click()`)
  await sleep(500)
  await shot('theme-light-settings.png')
  await ev(`document.querySelector('#modalSettings [data-close]')?.click()`)
  await sleep(300)

  console.log('\n③ 切回夜晚')
  await ev(`document.querySelector('#btnTheme').click()`)
  await sleep(600)
  console.log('   data-theme =', await ev(`document.documentElement.dataset.theme`))
  console.log('   body 背景 =', await ev(`getComputedStyle(document.body).backgroundColor`))
  await shot('theme-dark.png')

  console.log('\n④ 刷新后应记住选择')
  const saved = await ev(`localStorage.getItem('hub-theme')`)
  console.log('   localStorage =', saved)
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })