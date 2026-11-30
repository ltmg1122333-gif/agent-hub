'use strict'
/** 对比 Bing 网页搜索 vs 新闻搜索的结果质量 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

function stripTags(h) { return String(h).replace(/<[^>]*>/g, ' ').replace(/&ensp;/g, '').replace(/\s+/g, ' ').trim() }

async function grab(url) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' }, signal: AbortSignal.timeout(15000) })
  return r.text()
}

async function main() {
  const q = encodeURIComponent('人工智能 最新消息')

  console.log('══════ 网页搜索 ══════')
  let html = await grab(`https://cn.bing.com/search?q=${q}&setlang=zh-CN`)
  let parts = html.split('<li class="b_algo"').slice(1, 4)
  for (const p of parts) {
    const m = p.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
    if (m) console.log(' •', stripTags(m[2]).slice(0, 70), '|', m[1].slice(0, 60))
  }

  console.log('\n══════ 新闻搜索 ══════')
  html = await grab(`https://cn.bing.com/news/search?q=${q}&setlang=zh-CN`)
  console.log('页面长度:', html.length, ' newscard:', (html.match(/news-card/g) || []).length, ' b_algo:', (html.match(/b_algo/g) || []).length)
  parts = html.split('class="news-card"').slice(1, 4)
  console.log('news-card 块数:', parts.length)
  if (parts.length) {
    console.log(JSON.stringify(parts[0]).slice(0, 900))
  }
}

main()