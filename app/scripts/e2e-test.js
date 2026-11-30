'use strict'
/**
 * 端到端验证：执行循环 + 检查点 + 插话 + 决策点 + 工具执行。
 * 需要先启动 mock-server.js。
 *
 *   node scripts/mock-server.js &
 *   node scripts/e2e-test.js
 */
const path = require('path')
const fs = require('fs')

const WS = path.join(__dirname, '..', '.test-ws')
fs.rmSync(WS, { recursive: true, force: true })
fs.mkdirSync(WS, { recursive: true })
process.env.AGENTHUB_WORKSPACE = WS

const { Runtime } = require('../src/main/runtime')

const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const seen = []

function say(e) {
  switch (e.type) {
    case 'tool_start': console.log(`   🔧 ${e.name}  ${e.brief}`); break
    case 'tool_end': console.log(`      ${e.ok ? '✓' : '✗'} ${String(e.text).slice(0, 70).replace(/\n/g, ' ')}`); break
    case 'agent_msg': if (e.text) console.log(`   💬 ${String(e.text).replace(/\n/g, ' ').slice(0, 90)}`); break
    case 'checkpoint': console.log(`   ⚠️  检查点在「${e.site}」触发 → 待处理插话: ${e.pending}`); break
    case 'decision': console.log(`   ◈ 决策点: ${String(e.question).slice(0, 70)}`); break
    case 'system': console.log(`   · ${e.text}`); break
    case 'error': console.log(`   ✗ ${e.text}`); break
    case 'queued': console.log(`   → 已排队: ${e.text}`); break
    case 'agent_status': if (e.status !== 'running') console.log(`   [状态] ${e.status}`); break
  }
}

const rt = new Runtime((e) => {
  seen.push(e)
  if (e.type === 'checkpoint') setTimeout(() => rt.resolve('a1', { action: 'continue' }), 60)
  if (e.type === 'decision') setTimeout(() => rt.answer('a1', '保持现在的结构'), 60)
})

rt.configure({
  providers: [{ id: 'p1', name: 'mock', baseUrl: 'http://127.0.0.1:8787/v1', apiKey: 'mock', models: ['mock'] }],
  agents: [{ id: 'a1', name: '甲', color: '#4aa8ff', providerId: 'p1', model: 'mock' }],
  maxSteps: 8,
  temperature: 0
})

const origEmit = rt.emit.bind(rt)
rt.emit = (e) => { say(e); origEmit(e) }

;(async () => {
  const agent = rt.agents.get('a1')
  console.log('\n=== 任务开始 ===')
  const running = rt.run(agent, '建一个计划文件')

  await sleep(700)
  console.log('\n>>> [用户插话] 别放在 notes 目录，直接放根目录 \n')
  rt.interrupt('a1', '别放在 notes 目录，直接放根目录')

  await running

  console.log('\n=== 结果 ===')
  const tools = agent.history.filter(m => m.role === 'tool').length
  const hasInterrupt = agent.history.some(m => m.role === 'user' && String(m.content).includes('插话'))
  const wrote = fs.existsSync(path.join(WS, 'notes', 'plan.md'))

  console.log('工具调用次数  :', tools)
  console.log('写入了文件     :', wrote, fs.existsSync(path.join(WS, 'notes', 'plan.md')) ? '(notes/plan.md)' : '')
  console.log('插话进入历史   :', hasInterrupt)
  console.log('检查点触发次数 :', seen.filter(e => e.type === 'checkpoint').length)
  console.log('决策点触发次数 :', seen.filter(e => e.type === 'decision').length)
  console.log('最终回复        :', String(agent.history.filter(m => m.role === 'assistant' && m.content).pop()?.content || '').replace(/\n/g, ' '))

  const pass = tools >= 2 && hasInterrupt && wrote && seen.some(e => e.type === 'decision')
  console.log('\n' + (pass ? '✅ 全部通过' : '❌ 有检查项未通过'))
  process.exit(pass ? 0 : 1)
})()