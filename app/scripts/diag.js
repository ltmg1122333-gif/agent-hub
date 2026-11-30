'use strict'
async function main() {
  const list = await (await fetch('http://127.0.0.1:9222/json/list')).json()
  const page = list.find(t => t.type === 'page' && /index\.html/.test(t.url))
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej })
  let id = 0
  const pending = new Map()
  const logs = []
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data)
    if (m.method === 'Runtime.consoleAPICalled') {
      logs.push(m.params.type + ': ' + m.params.args.map(a => a.value ?? a.description ?? '').join(' '))
    }
    if (m.method === 'Runtime.exceptionThrown') {
      logs.push('EXC: ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text))
    }
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result) }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id; pending.set(mid, { resolve, reject }); ws.send(JSON.stringify({ id: mid, method, params }))
  })
  const ev = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })
    if (r.exceptionDetails) return 'ERR: ' + (r.exceptionDetails.exception?.description || '').split('\n')[0]
    return r.result?.value
  }

  await send('Runtime.enable')
  await send('Page.enable')
  await send('Page.reload', { ignoreCache: true })
  await new Promise(r => setTimeout(r, 3500))

  console.log('=== 状态 ===')
  console.log('roster        :', JSON.stringify(await ev(`(window.state||{}).roster?.length`)))
  console.log('selected      :', await ev(`[...(window.state?.selected||[])]`))
  console.log('send disabled :', await ev(`document.querySelector('#send').disabled`))
  console.log('send onclick  :', await ev(`!!document.querySelector('#send').onclick`))
  console.log('input listener:', await ev(`document.querySelector('#input').oninput !== null || getEventListeners ? 'n/a' : 'n/a'`))
  console.log('chip on       :', await ev(`document.querySelectorAll('#targets .chip.on').length`))
  console.log('btnSendText   :', await ev(`document.querySelector('#send').textContent`))
  console.log('hub api       :', await ev(`typeof window.hub?.send`))

  // 手动触发一次发送，看有没有反应
  console.log('\n=== 手动发送 ===')
  await ev(`(() => {
    const i = document.querySelector('#input')
    i.value = 'diag test'
    i.dispatchEvent(new Event('input'))
    return document.querySelector('#send').disabled
  })()`).then(v => console.log('after input, disabled =', v))

  console.log('\n=== 控制台日志 ===')
  console.log(logs.join('\n') || '(无)')
  ws.close()
}
main().catch(e => { console.error(e.message); process.exit(1) })