'use strict'
const t = require('../src/main/tools')
const cases = {
  '正常': '{"path":"a.html","content":"x"}',
  '末尾多一个括号': '{"path":"a.html","content":"<html></html>"}}',
  '截断缺结尾': '{"path":"a.html","content":"<html><body>hi',
  '空字符串': '',
  '完全乱码': 'not json at all'
}
for (const [k, v] of Object.entries(cases)) {
  const r = t.parseArgs(v)
  console.log(k.padEnd(10), '->', r === null ? 'null(不可修复)' : JSON.stringify(r).slice(0, 90))
}