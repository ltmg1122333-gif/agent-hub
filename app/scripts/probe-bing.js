'use strict'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

;(async () => {
  const q = encodeURIComponent('人工智能 最新新闻')
  const r = await fetch(`https://cn.bing.com/search?q=${q}&setlang=zh-CN`, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' },
    signal: AbortSignal.timeout(15000)
  })
  const html = await r.text()

  const idx = []
  let p = -1
  while ((p = html.indexOf('b_algo', p + 1)) !== -1 && idx.length < 6) idx.push(p)
  console.log('b_algo 出现位置:', idx.join(', '))

  for (const [n, i] of idx.slice(1, 3).entries()) {
    console.log(`\n===== 位置 ${i} 前后 =====`)
    console.log(JSON.stringify(html.slice(i - 60, i + 700)))
  }

  console.log('\n===== 常规正则抓 h2>a =====')
  const re = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>\s*<\/h2>/g
  let m, c = 0
  while ((m = re.exec(html)) && c < 4) {
    c++
    console.log(c, '|', m[1].slice(0, 90), '|', m[2].replace(/<[^>]+>/g, '').slice(0, 60))
  }
})()