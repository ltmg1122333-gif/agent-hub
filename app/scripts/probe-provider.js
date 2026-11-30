'use strict'
/** 探测一个 OpenAI 兼容通道：模型列表 / 基础对话 / 联网搜索 */
const BASE = process.argv[2]
const KEY = process.argv[3]
const MODEL = process.argv[4] || 'qwen-plus'

const H = { 'Content-Type': 'application/json', Authorization: `Bearer ${KEY}` }

async function j(url, opt = {}) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(new Error('timeout')), 60000)
  try {
    const r = await fetch(url, { ...opt, signal: ctrl.signal })
    const text = await r.text()
    let body
    try { body = JSON.parse(text) } catch { body = text.slice(0, 500) }
    return { status: r.status, body }
  } catch (e) {
    return { status: -1, body: String(e.message) }
  } finally { clearTimeout(t) }
}

;(async () => {
  console.log('base =', BASE)

  console.log('\n=== 1) GET /models ===')
  const m = await j(BASE.replace(/\/+$/, '') + '/models', { headers: H })
  if (m.status === 200 && m.body?.data) {
    const ids = m.body.data.map(x => x.id)
    console.log('数量:', ids.length)
    console.log(ids.filter(x => /qwen|qvq|qwq|wanx/i.test(x)).join(', ') || '(无 qwen 前缀)')
    console.log('全部前 30:', ids.slice(0, 30).join(', '))
  } else {
    console.log('失败:', m.status, JSON.stringify(m.body).slice(0, 300))
  }

  console.log('\n=== 2) 基础对话 ===')
  const c1 = await j(BASE.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', headers: H,
    body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: '用一句话说明你是谁' }] })
  })
  console.log('status:', c1.status)
  console.log('reply :', c1.status === 200
    ? (c1.body.choices?.[0]?.message?.content || '').slice(0, 120)
    : JSON.stringify(c1.body).slice(0, 300))

  console.log('\n=== 3) 联网搜索（enable_search: true）===')
  const c2 = await j(BASE.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', headers: H,
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: '最近一周有什么值得关注的 AI 新闻？挑一条，给出日期和来源。' }],
      enable_search: true,
      search_options: { forced_search: true }
    })
  })
  console.log('status:', c2.status)
  if (c2.status === 200) {
    const msg = c2.body.choices?.[0]?.message
    console.log('reply :', (msg?.content || '').slice(0, 400))
    const keys = Object.keys(c2.body.choices?.[0] || {})
    console.log('choice 字段:', keys.join(', '))
    if (msg?.search_info) console.log('search_info:', JSON.stringify(msg.search_info).slice(0, 400))
    if (c2.body.usage?.plugins) console.log('usage.plugins:', JSON.stringify(c2.body.usage.plugins).slice(0, 300))
  } else {
    console.log('失败:', JSON.stringify(c2.body).slice(0, 400))
  }

  console.log('\n=== 4) 工具调用（function calling）===')
  const c3 = await j(BASE.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST', headers: H,
    body: JSON.stringify({
      model: MODEL,
      messages: [{ role: 'user', content: '帮我把「你好」写进 note.txt，用工具。' }],
      tools: [{
        type: 'function',
        function: {
          name: 'write_file',
          description: '写文件',
          parameters: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] }
        }
      }],
      tool_choice: 'auto'
    })
  })
  console.log('status:', c3.status)
  if (c3.status === 200) {
    const tc = c3.body.choices?.[0]?.message?.tool_calls
    console.log('tool_calls:', tc ? JSON.stringify(tc).slice(0, 300) : '(没有触发工具调用)')
  } else {
    console.log('失败:', JSON.stringify(c3.body).slice(0, 300))
  }
})()