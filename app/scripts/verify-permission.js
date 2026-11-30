'use strict'
/** 验证执行命令前的确认卡片：拒绝一次、允许一次 */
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

  console.log('① 让 DeepSeek（标准权限）跑一条命令')
  await ev(`(() => {
    [...document.querySelectorAll('#targets .chip')].forEach(c => {
      const want = c.dataset.t === 'a-deepseek'
      if (want !== c.classList.contains('on')) c.click()
    })
    const i = document.querySelector('#input')
    i.value = '用 run_command 执行 Get-ChildItem，列出工作区有哪些文件，然后告诉我数量。'
    i.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  let cardCount = 0
  for (let k = 0; k < 40; k++) {
    await sleep(1000)
    cardCount = await ev(`document.querySelectorAll('.card.confirm').length`)
    if (cardCount > 0) break
    await ev(`document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())`)
  }
  console.log('   确认卡片数:', cardCount)
  if (!cardCount) { console.log('❌ 没有弹出确认卡片'); ws.close(); return }

  console.log('   卡片内容:', await ev(`document.querySelector('.card.confirm .cmd')?.textContent?.slice(0,90)`))
  await shot('perm-01-confirm.png')

  console.log('\n② 先拒绝')
  await ev(`document.querySelector('.card.confirm [data-allow="0"]').click()`)
  await sleep(600)
  console.log('   卡片状态:', await ev(`document.querySelector('.card.confirm .resolved')?.textContent`))

  // 等它重试
  for (let k = 0; k < 40; k++) {
    await sleep(1000)
    await ev(`document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())`)
    const busy = await ev(`[...document.querySelectorAll('#memberList .member .st')].some(s => !s.textContent.includes('空闲'))`)
    if (!busy) break
  }
  console.log('   拒绝后回复:', await ev(`(() => { const a = document.querySelectorAll('.msg.agent .body'); return a.length ? a[a.length-1].textContent.replace(/\\s+/g,' ').slice(0,150) : '' })()`))

  console.log('\n③ 再来一次，这次允许')
  await ev(`(() => {
    const i = document.querySelector('#input')
    i.value = '再试一次：用 run_command 执行 Get-ChildItem 列出文件。'
    i.dispatchEvent(new Event('input'))
    document.querySelector('#send').click()
    return true
  })()`)

  for (let k = 0; k < 40; k++) {
    await sleep(1000)
    cardCount = await ev(`document.querySelectorAll('.card.confirm').length`)
    if (cardCount > 0) break
    await ev(`document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())`)
  }
  if (cardCount) {
    await ev(`document.querySelectorAll('.card.confirm [data-allow="1"]').forEach(b => b.click())`)
    console.log('   已允许')
  } else {
    console.log('   （这次没弹卡片，可能模型换了做法）')
  }

  for (let k = 0; k < 40; k++) {
    await sleep(1000)
    await ev(`document.querySelectorAll('.card.checkpoint .card-b [data-act="continue"]').forEach(b => b.click())`)
    const busy = await ev(`[...document.querySelectorAll('#memberList .member .st')].some(s => !s.textContent.includes('空闲'))`)
    if (!busy) break
  }

  await shot('perm-02-result.png')
  console.log('\n最终回复:', await ev(`(() => { const a = document.querySelectorAll('.msg.agent .body'); return a.length ? a[a.length-1].textContent.replace(/\\s+/g,' ').slice(0,200) : '' })()`))
  ws.close()
})().catch(e => { console.error('失败:', e.message); process.exit(1) })