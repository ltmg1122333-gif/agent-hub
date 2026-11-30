'use strict'
const s = require('../src/main/search')

const queries = [
  '人工智能 最新消息',
  'AI news November 2026',
  '2026年11月 AI 大模型 发布会 新闻',
  '本周 AI 行业 大事'
]

;(async () => {
  for (const q of queries) {
    console.log('\n══════', q, '══════')
    try {
      const t = await s.webSearch(q, 4)
      console.log(t.slice(0, 800))
    } catch (e) {
      console.log('FAIL:', e.message)
    }
  }
})()