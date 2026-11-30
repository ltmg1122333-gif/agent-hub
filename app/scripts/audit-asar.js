'use strict'
const fs = require('fs')

const buf = fs.readFileSync('dist/win-unpacked/resources/app.asar')
const text = buf.toString('utf8')

for (const needle of ['sk-', 'deepseek.com', 'aliyuncs', 'qwen-image', '8d197501', 'XDXYIDM']) {
  const hits = []
  let i = -1
  while ((i = text.indexOf(needle, i + 1)) !== -1 && hits.length < 6) {
    hits.push(text.slice(Math.max(0, i - 70), i + 70).replace(/\n/g, ' '))
  }
  console.log(`\n=== "${needle}" 命中 ${hits.length} 处（最多列 6）===`)
  hits.forEach((h, k) => console.log(` ${k + 1}. …${h}…`))
}