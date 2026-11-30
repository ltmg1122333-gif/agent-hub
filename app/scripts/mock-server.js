'use strict'
/**
 * 本地 mock —— 一个假的 OpenAI 兼容服务，用来在没有任何 API Key 的情况下
 * 端到端验证：agent 执行循环 / 检查点 / 插话 / 回滚 / 交接。
 *
 *   node scripts/mock-server.js [端口]
 */
const http = require('http')

const PORT = Number(process.argv[2]) || 8787
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

let callSeq = 0

function json(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(obj))
}

const server = http.createServer((req, res) => {
  if (req.method !== 'POST') return json(res, 404, { error: 'not found' })

  let body = ''
  req.on('data', c => { body += c })
  req.on('end', async () => {
    let payload = {}
    try { payload = JSON.parse(body || '{}') } catch {}

    const msgs = payload.messages || []
    const toolMsgs = msgs.filter(m => m.role === 'tool')
    const userMsgs = msgs.filter(m => m.role === 'user')
    const lastUser = userMsgs[userMsgs.length - 1]?.content || ''

    await sleep(1400) // 留出插话的时间窗

    let message

    if (toolMsgs.length === 0) {
      // 第一轮：先思考，然后动手写文件
      message = {
        role: 'assistant',
        content: '先在工作区建一个计划文件。',
        tool_calls: [{
          id: `call_${++callSeq}`,
          type: 'function',
          function: {
            name: 'write_file',
            arguments: JSON.stringify({
              path: 'notes/plan.md',
              content: '# 计划\n\n- 目标：验证插话与检查点\n- 步骤一：写文件\n'
            })
          }
        }]
      }
    } else if (toolMsgs.length === 1) {
      // 第二轮：跑条命令看看结果
      message = {
        role: 'assistant',
        content: '文件建好了，跑命令确认一下内容。',
        tool_calls: [{
          id: `call_${++callSeq}`,
          type: 'function',
          function: { name: 'run_command', arguments: JSON.stringify({ command: 'type notes\\plan.md' }) }
        }]
      }
    } else if (toolMsgs.length === 2) {
      // 第三轮：显式抛一个决策点
      message = {
        role: 'assistant',
        content: '',
        tool_calls: [{
          id: `call_${++callSeq}`,
          type: 'function',
          function: {
            name: 'ask_user',
            arguments: JSON.stringify({
              question: '计划里要不要加一节「风险」？我在这一步做了个判断：默认不加。',
              options: ['加一节风险', '保持现在的结构']
            })
          }
        }]
      }
    } else {
      const note = String(lastUser).includes('插话') || String(lastUser).includes('用户插话')
        ? '（已按你的插话调整）'
        : ''
      message = {
        role: 'assistant',
        content: `搞定 ${note}\n\n产出：notes/plan.md，含目标与步骤。命令验证通过。`
      }
    }

    json(res, 200, {
      id: 'mock-' + Date.now(),
      object: 'chat.completion',
      model: payload.model || 'mock',
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 }
    })
  })
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock] OpenAI 兼容服务已启动: http://127.0.0.1:${PORT}/v1`)
  console.log('[mock] 在应用「设置」里把 Base URL 填这个地址，API Key 随便填，模型名随便填。')
})