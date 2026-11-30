'use strict'
const s = require('../src/main/search')

const cases = ['人工智能 最新消息', 'AI 最新消息', 'AI 资讯', '人工智能 资讯', 'AI 新闻', '大模型 新闻']

;(async () => {
  for (const q of cases) {
    try {
      const t = await s.webSearch(q, 3)
      const off = s.looksOff(parse(t))
      const head = t.split('\n')[0]
      console.log(`${off ? '✗跑偏' : '✓可用'}  ${q.padEnd(14)} → ${head.slice(0, 60)}`)
    } catch (e) {
      console.log(`FAIL  ${q.padEnd(14)} → ${e.message}`)
    }
  }
})()

function parse(text) {
  return text.split('\n\n').map(block => {
    const lines = block.split('\n')
    return {
      title: (lines[0] || '').replace(/^\d+\.\s*/, ''),
      summary: lines[1] || '',
      site: (lines.find(l => l.includes('来源：')) || '').replace(/.*来源：/, '').split(/\s+/)[0]
    }
  })
}