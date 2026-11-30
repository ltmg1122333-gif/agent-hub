'use strict'
/** 探测：本机能否访问常见搜索入口，以及返回内容是否可解析 */
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'

async function probe(name, url, check) {
  const t0 = Date.now()
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' },
      signal: AbortSignal.timeout(15000)
    })
    const txt = await r.text()
    const ms = Date.now() - t0
    const hit = check(txt)
    console.log(`${name.padEnd(28)} ${r.status}  ${String(ms).padStart(5)}ms  ${txt.length} 字符  ${hit}`)
  } catch (e) {
    console.log(`${name.padEnd(28)} FAIL  ${String(Date.now() - t0).padStart(5)}ms  ${e.message}`)
  }
}

;(async () => {
  const q = encodeURIComponent('人工智能 最新新闻')

  await probe('cn.bing.com', `https://cn.bing.com/search?q=${q}&setlang=zh-CN`,
    t => `b_algo=${(t.match(/b_algo/g) || []).length}`)
  await probe('www.bing.com', `https://www.bing.com/search?q=${q}`,
    t => `b_algo=${(t.match(/b_algo/g) || []).length}`)
  await probe('html.duckduckgo.com', `https://html.duckduckgo.com/html/?q=${q}`,
    t => `result__a=${(t.match(/result__a/g) || []).length}`)
  await probe('lite.duckduckgo.com', `https://lite.duckduckgo.com/lite/?q=${q}`,
    t => `result-link=${(t.match(/result-link/g) || []).length}`)
  await probe('ddg instant api', `https://api.duckduckgo.com/?q=${q}&format=json&no_html=1`,
    t => `RelatedTopics=${(t.match(/RelatedTopics/g) || []).length}`)
  await probe('baidu', `https://www.baidu.com/s?wd=${q}`,
    t => `c-container=${(t.match(/c-container/g) || []).length}`)
  await probe('sogou', `https://www.sogou.com/web?query=${q}`,
    t => `vrwrap=${(t.match(/vrwrap/g) || []).length}`)
  await probe('google', `https://www.google.com/search?q=${q}`,
    t => `length=${t.length}`)
})()