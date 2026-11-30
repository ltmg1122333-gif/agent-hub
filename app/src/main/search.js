'use strict'
/**
 * 应用侧联网检索。
 * 不依赖服务商是否支持 enable_search —— 直接抓 Bing 的 HTML 结果页。
 * 国内可访问（cn.bing.com），DuckDuckGo / Google 在这台机器上不通。
 */

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36'
const CACHE_TTL = 5 * 60_000
const cache = new Map()

function decodeEntities(s) {
  return String(s)
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
}

function stripTags(html) {
  return decodeEntities(String(html).replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

function hostOf(u) {
  try { return new URL(u).hostname.replace(/^www\./, '') } catch { return '' }
}

function parseBing(html, limit) {
  const out = []
  const parts = html.split('<li class="b_algo"').slice(1)
  for (const part of parts) {
    if (out.length >= limit) break
    const m = part.match(/<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/)
    if (!m) continue
    const url = decodeEntities(m[1])
    const title = stripTags(m[2])
    if (!title || !/^https?:/i.test(url)) continue

    const mp = part.match(/<p[^>]*>([\s\S]*?)<\/p>/)
    let summary = mp
      ? stripTags(mp[1].replace(/<a[^>]*b_algoReadMore[\s\S]*?<\/a>/gi, ''))
      : ''
    if (summary.length > 260) summary = summary.slice(0, 260) + '…'

    out.push({ title, url, site: hostOf(url), summary })
  }
  return out
}

async function fetchBing(query, limit) {
  const url = `https://cn.bing.com/search?q=${encodeURIComponent(query)}&setlang=zh-CN&count=${limit}`
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      Accept: 'text/html,application/xhtml+xml'
    },
    signal: AbortSignal.timeout(15_000)
  })
  if (!res.ok) throw new Error(`Bing 返回 ${res.status}`)
  const html = await res.text()
  return parseBing(html, limit)
}

/** 结果是不是跑偏了（中文搜索很容易被拆词，返回「人工」的词典释义这种） */
const OFF_HOSTS = /(^|\.)(baike\.baidu\.com|zdic\.net|hanyuguoxue\.com|dict\.[a-z.]+|cidian\.[a-z.]+|zdict\.)/i
const OFF_WORDS = /汉语国学|新华字典|词语解释|说文解字|注音|拼音|部首/

function looksOff(results) {
  if (!results.length) return true
  const bad = results.filter(r => OFF_HOSTS.test(r.site) || OFF_WORDS.test(r.title + r.summary)).length
  return bad >= Math.ceil(results.length * 0.4)
}

/** 把容易被拆词的说法换成稳的说法：人工智能 → AI，去掉年份日期 */
function normalizeQuery(q) {
  return String(q)
    .replace(/人工智能|大模型|智能模型/g, 'AI')
    .replace(/\b20\d{2}\s*年?/g, ' ')
    .replace(/\d{1,2}\s*月\s*\d{0,2}\s*日?/g, ' ')
    .replace(/本周|今天|今日|最近|最新|动态|新闻|资讯/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** 返回给模型的文本 */
async function webSearch(query, limit = 5) {
  const q = String(query || '').trim()
  if (!q) throw new Error('检索词为空')

  const key = q.toLowerCase()
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < CACHE_TTL) return hit.text

  let results = await fetchBing(q, limit)

  // 跑偏就换成稳的说法再搜一次（中文长词被拆成词典义是最常见的情况）
  if (looksOff(results)) {
    const core = normalizeQuery(q) || q
    const alt = core + ' 资讯'
    const retry = await fetchBing(alt, limit).catch(() => [])
    if (retry.length && !looksOff(retry)) results = retry
  }

  if (!results.length) throw new Error('没有解析到结果（可能是搜索页结构变化或被限流）')

  const text = results
    .map((r, i) => `${i + 1}. ${r.title}\n   ${r.summary || '(无摘要)'}\n   来源：${r.site}  ${r.url}`)
    .join('\n\n')

  cache.set(key, { at: Date.now(), text })
  if (cache.size > 60) cache.delete(cache.keys().next().value)
  return text
}

module.exports = { webSearch, parseBing, stripTags, looksOff, normalizeQuery }