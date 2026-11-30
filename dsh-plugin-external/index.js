/**
 * 协作模型（external-ai）
 *
 * 干两件事：
 * 1. 给主 Agent 一个 ask_external_model 工具 —— 把子任务外包给千问等外部模型
 * 2. 起一个只监听 127.0.0.1 的小接口，供右侧浮动小窗直接调用
 *
 * 配置存在 ~/.dsh-external-ai.json（不动用户的 profile 配置）。
 */
import http from 'node:http'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

// 模块顶层不能抛异常，否则整个插件加载失败 —— 全部兜住
let HERE = ''
try {
  HERE = path.dirname(fileURLToPath(import.meta.url))
} catch (err) {
  console.error('[external-ai] 定位插件目录失败：', String(err?.message || err).slice(0, 120))
}

/** DSH 跑在 Electron 主进程里，这里能拿到 BrowserWindow 就能开真正的独立窗口 */
let electron = null
let requireCjs = null
try {
  requireCjs = createRequire(import.meta.url)
  electron = requireCjs('electron')
} catch (err) {
  console.error('[external-ai] 拿不到 electron：', String(err?.message || err).slice(0, 120))
}

/** 各种可能的取用途径都试一遍，用来判断这个环境能不能开原生窗口 */
function probeElectron() {
  const out = {}
  const attempt = (name, fn) => {
    try {
      const v = fn()
      if (!v) { out[name] = 'null'; return }
      out[name] = typeof v + (v.BrowserWindow ? ' +BrowserWindow' : ' 无BrowserWindow')
    } catch (err) {
      out[name] = 'err: ' + String(err?.message || err).slice(0, 70)
    }
  }
  attempt('createRequire', () => requireCjs && requireCjs('electron'))
  attempt('globalThis.require', () => globalThis.require && globalThis.require('electron'))
  attempt('process.mainModule', () => process.mainModule && process.mainModule.require('electron'))
  attempt('process.getBuiltinModule', () => process.getBuiltinModule && process.getBuiltinModule('electron'))
  attempt('module.createRequire', () => globalThis.module && globalThis.module.createRequire && globalThis.module.createRequire(process.argv[1] || '.')('electron'))
  out.versions = { electron: process.versions.electron || null, node: process.versions.node }
  out.hasProcessType = typeof process.type === 'string' ? process.type : null
  return out
}

export const name = 'external-ai'
export const inject = ['tools', 'systemPrompt']

const CFG_FILE = path.join(os.homedir(), '.dsh-external-ai.json')

const DEFAULTS = {
  enabled: true,
  involvement: 'high',   // 'low' 自动发送 | 'high' 先给用户看
  port: 47823,
  models: []
}

function loadConfig(patchConfig) {
  let stored = {}
  try {
    stored = JSON.parse(fs.readFileSync(CFG_FILE, 'utf8'))
  } catch {}
  const cfg = { ...DEFAULTS, ...(patchConfig || {}), ...stored }
  if (!Array.isArray(cfg.models)) cfg.models = []
  return cfg
}

function saveConfig(cfg) {
  try {
    fs.writeFileSync(CFG_FILE, JSON.stringify(cfg, null, 2), 'utf8')
    return true
  } catch (err) {
    console.error('[external-ai] 保存配置失败:', err.message)
    return false
  }
}

/** 找模型：按 id 或模型名，缺省用第一个 */
function pickModel(cfg, wanted) {
  if (!cfg.models.length) throw new Error('还没有配置任何协作模型')
  if (!wanted) return cfg.models[0]
  const hit = cfg.models.find(m => m.id === wanted || m.model === wanted || m.name === wanted)
  return hit || cfg.models[0]
}

function normalizeBase(url) {
  return String(url || '').trim().replace(/\/+$/, '')
}

/** OpenAI 兼容的对话调用 */
async function chatOnce(model, messages, timeoutMs = 180000) {
  const base = normalizeBase(model.baseUrl)
  if (!base) throw new Error(`模型「${model.name || model.model}」没有填 Base URL`)
  if (!model.apiKey) throw new Error(`模型「${model.name || model.model}」没有填 API Key`)

  const res = await fetch(base + '/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + model.apiKey
    },
    body: JSON.stringify({
      model: model.model,
      messages,
      temperature: typeof model.temperature === 'number' ? model.temperature : 0.7
    }),
    signal: AbortSignal.timeout(timeoutMs)
  })

  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 300)}`)

  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('返回的不是 JSON：' + text.slice(0, 200))
  }
  const content = data?.choices?.[0]?.message?.content
  if (typeof content !== 'string') throw new Error('返回里没有 choices[0].message.content')
  return content
}

/** OpenAI 兼容的图像生成：尺寸格式各家不同，两种都试一遍 */
async function imageOnce(model, prompt, timeoutMs = 240000) {
  const base = normalizeBase(model.baseUrl)
  if (!base) throw new Error('图像模型没有填 Base URL')

  const wanted = model.imageSize ? [String(model.imageSize)] : []
  const sizes = [...new Set([...wanted, '1024*1024', '1024x1024'])]

  let lastErr = null
  for (const size of sizes) {
    try {
      return await imageRequest(base, model, prompt, size, timeoutMs)
    } catch (err) {
      lastErr = err
      // 只有「尺寸不被接受」才换一种再试，其它错误直接抛
      if (!/size|尺寸|1024|invalid|400/i.test(String(err?.message || ''))) throw err
    }
  }
  throw lastErr || new Error('出图失败')
}

async function imageRequest(base, model, prompt, size, timeoutMs) {
  const imageModel = model.imageModel || model.model
  const res = await fetch(base + '/images/generations', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + model.apiKey
    },
    body: JSON.stringify({
      model: imageModel,
      prompt,
      n: 1,
      size
    }),
    signal: AbortSignal.timeout(timeoutMs)
  })

  const text = await res.text()
  if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 300)}`)

  let data
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('返回的不是 JSON：' + text.slice(0, 200))
  }

  const item = data?.data?.[0] || data?.output?.results?.[0]
  if (!item) throw new Error('返回里没有图片')

  if (item.b64_json) return { b64: item.b64_json, mime: 'image/png' }

  const url = item.url
  if (!url) throw new Error('返回里既没有 b64_json 也没有 url')
  const img = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!img.ok) throw new Error('下载图片失败：HTTP ' + img.status)
  const buf = Buffer.from(await img.arrayBuffer())
  return { b64: buf.toString('base64'), mime: img.headers.get('content-type') || 'image/png' }
}

/** 只监听本机的小接口，给协作小窗用 */
function startServer(cfg, getCfg, setCfg, pending, transcript, windowState, openWindow) {
  const server = http.createServer(async (req, res) => {
    const cors = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS'
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors)
      res.end()
      return
    }

    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...cors })
      res.end(JSON.stringify(body))
    }

    const readBody = () => new Promise(resolve => {
      let raw = ''
      req.on('data', c => { raw += c; if (raw.length > 4_000_000) req.destroy() })
      req.on('end', () => {
        try { resolve(JSON.parse(raw || '{}')) } catch { resolve({}) }
      })
    })

    try {
      const url = new URL(req.url, 'http://127.0.0.1')
      const current = getCfg()

      if (url.pathname === '/state') {
        return send(200, {
          ok: true,
          enabled: current.enabled,
          involvement: current.involvement,
          canFloat: !!(electron && electron.BrowserWindow),
          models: current.models.map(m => ({
            id: m.id, name: m.name, model: m.model, baseUrl: m.baseUrl,
            imageModel: m.imageModel || '', kind: m.kind || 'chat'
          }))
        })
      }

      if (url.pathname === '/window') {
        // 独立窗口的页面：直接在浏览器/子窗口里打开，就能拖出 DSH
        try {
          const html = fs.readFileSync(path.join(HERE, 'window.html'), 'utf8')
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...cors })
          res.end(html)
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...cors })
          res.end('window.html 读不到：' + err.message)
        }
        return
      }

      if (url.pathname === '/window.js') {
        try {
          const js = fs.readFileSync(path.join(HERE, 'window.js'), 'utf8')
          res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8', ...cors })
          res.end(js)
        } catch (err) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', ...cors })
          res.end('window.js 读不到：' + err.message)
        }
        return
      }

      if (url.pathname === '/probe-electron') {
        return send(200, probeElectron())
      }

      if (url.pathname === '/open-window' && req.method === 'POST') {
        const body = await readBody()
        openWindow(body.theme === 'dark' ? 'dark' : 'light')
        return send(200, { ok: true })
      }

      if (url.pathname === '/config' && req.method === 'POST') {
        const body = await readBody()
        const next = { ...current, ...body }
        setCfg(next)
        return send(200, { ok: true })
      }

      // ── 待用户放行的外包任务（参与度高时）
      if (url.pathname === '/pending') {
        const first = pending.first()
        return send(200, { ok: true, item: first ? first.item : null })
      }

      // 协作小窗的开关状态：只有开着才允许主对话往外转任务
      if (url.pathname === '/open-state' && req.method === 'POST') {
        const body = await readBody()
        windowState.open = !!body.open
        return send(200, { ok: true, open: windowState.open })
      }

      // 主对话 ↔ 协作模型 的完整往来，小窗按这个渲染
      if (url.pathname === '/transcript') {
        return send(200, { ok: true, list: transcript.list(), open: windowState.open })
      }

      if (url.pathname === '/approve' && req.method === 'POST') {
        const body = await readBody()
        const done = pending.resolve(String(body.id || ''), !!body.allow)
        return send(200, { ok: done })
      }

      // ── 模型增删
      if (url.pathname === '/models/add' && req.method === 'POST') {
        const body = await readBody()
        const m = body.model || {}
        if (!m.name || !m.baseUrl || !m.model) return send(400, { ok: false, error: '名称 / Base URL / 模型名 都要填' })
        const next = {
          ...current,
          models: [...current.models, {
            id: m.id || 'm' + Date.now().toString(36),
            name: String(m.name),
            baseUrl: String(m.baseUrl),
            apiKey: String(m.apiKey || ''),
            model: String(m.model),
            imageModel: String(m.imageModel || ''),
            kind: m.imageModel ? 'image' : 'chat'
          }]
        }
        setCfg(next)
        return send(200, { ok: true })
      }

      if (url.pathname === '/models/remove' && req.method === 'POST') {
        const body = await readBody()
        const next = { ...current, models: current.models.filter(m => m.id !== body.id) }
        setCfg(next)
        return send(200, { ok: true })
      }

      if (url.pathname === '/chat' && req.method === 'POST') {
        const body = await readBody()
        const model = pickModel(current, body.modelId)
        const prompt = String(body.prompt || '').trim()
        if (!prompt) return send(400, { ok: false, error: '内容是空的' })

        const messages = []
        if (model.system) messages.push({ role: 'system', content: model.system })
        if (Array.isArray(body.history)) {
          for (const h of body.history.slice(-12)) {
            if (h && h.role && h.content) messages.push({ role: h.role, content: String(h.content) })
          }
        }
        messages.push({ role: 'user', content: prompt })

        const text = await chatOnce(model, messages)
        return send(200, { ok: true, text, model: model.name || model.model })
      }

      if (url.pathname === '/image' && req.method === 'POST') {
        const body = await readBody()
        const model = pickModel(current, body.modelId)
        const prompt = String(body.prompt || '').trim()
        if (!prompt) return send(400, { ok: false, error: '提示词是空的' })

        const img = await imageOnce(model, prompt)
        return send(200, {
          ok: true,
          image: `data:${img.mime};base64,${img.b64}`,
          model: model.name || model.model
        })
      }

      return send(404, { ok: false, error: 'not found' })
    } catch (err) {
      return send(500, { ok: false, error: String(err?.message || err) })
    }
  })

  server.on('error', err => {
    console.error('[external-ai] 本地接口启动失败:', err.message)
  })

  server.listen(cfg.port, '127.0.0.1')
  return server
}

export function apply(ctx, rawConfig) {
  let cfg = loadConfig(rawConfig)
  const getCfg = () => cfg
  const setCfg = next => { cfg = { ...cfg, ...next }; saveConfig(cfg) }

  // ── 独立窗口：真的能拖出 DSH 的那种
  let win = null
  function openWindow(theme) {
    const BW = electron?.BrowserWindow
    if (!BW) throw new Error('当前环境不支持独立窗口')

    if (win && !win.isDestroyed()) { win.show(); win.focus(); return }

    win = new BW({
      width: 420,
      height: 600,
      minWidth: 320,
      minHeight: 300,
      title: '协作模型',
      frame: true,
      autoHideMenuBar: true,
      backgroundColor: theme === 'dark' ? '#1a1f26' : '#ffffff',
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
    })

    win.loadFile(path.join(HERE, 'window.html'), {
      query: { theme: theme === 'dark' ? 'dark' : 'light' }
    })
    win.on('closed', () => { win = null })
    win.setMenuBarVisibility?.(false)
  }

  // ── 待用户放行的外包任务
  let seq = 0
  const waiting = new Map()   // id -> { item, resolve, timer }
  const pending = {
    first() {
      for (const v of waiting.values()) return { id: v.item.id, item: v.item }
      return null
    },
    ask(item) {
      const id = 'p' + (++seq)
      return new Promise(resolve => {
        const timer = setTimeout(() => {
          waiting.delete(id)
          resolve({ allow: false, timeout: true })
        }, 300_000)
        waiting.set(id, { item: { ...item, id }, resolve: v => { clearTimeout(timer); resolve(v) }, timer })
      })
    },
    resolve(id, allow) {
      const w = waiting.get(id)
      if (!w) return false
      clearTimeout(w.timer)
      waiting.delete(id)
      w.resolve({ allow })
      return true
    }
  }

  // ── 协作小窗是否打开：关着就不许主对话往外转
  const windowState = { open: false }

  // ── 协作往来记录：主对话转出去的每一次都在这里，供小窗显示
  const records = []
  let recSeq = 0
  const transcript = {
    add(rec) {
      const item = { id: 'r' + (++recSeq), at: Date.now(), status: 'pending', ...rec }
      records.push(item)
      // 只留最近 12 条，避免图片把内存撑爆
      while (records.length > 12) records.shift()
      return item.id
    },
    patch(id, patch) {
      const r = records.find(x => x.id === id)
      if (r) Object.assign(r, patch)
    },
    list() { return records.slice() }
  }

  // ── 本地接口（协作小窗用）
  let server = null
  try {
    server = startServer(cfg, getCfg, setCfg, pending, transcript, windowState, openWindow)
  } catch (err) {
    console.error('[external-ai] 接口没起来:', err.message)
  }
  ctx.effect(() => () => {
    try { server?.close() } catch {}
    for (const w of waiting.values()) { clearTimeout(w.timer); w.resolve({ allow: false }) }
    waiting.clear()
  })

  // ── 系统提示：明确要求走工具，别去摸内部接口
  try {
    ctx.systemPrompt.section({
      name: 'external-ai/collaboration',
      text: () => [
        '## 协作模型',
        '',
        '需要让千问等外部模型干活（出图、换一个模型的视角、把子任务外包出去）时，**直接调用 ask_external_model 工具**。',
        '',
        '- `kind: "image"` 让它出图，`kind: "chat"`（默认）要文字',
        '- 不要自己去读插件源码，也不要直接请求 `http://127.0.0.1:47823` 的本地接口 —— 那是插件的内部通道，绕过去会跳过用户的放行确认，请求也不会出现在协作小窗里',
        '- 出图要 30~90 秒，耐心等一次就好，不要因为慢就换别的方式重试'
      ].join('\n')
    })
  } catch (err) {
    console.error('[external-ai] 系统提示注册失败：', String(err?.message || err).slice(0, 120))
  }

  // ── 给主 Agent 的工具
  ctx.tools.register({
    name: 'ask_external_model',
    description:
      '把一段任务交给协作模型（千问等）处理并取回结果。适用于自己不方便做的部分，比如让它画一张图、或者用另一个模型的观点写一段文字。',
    parameters: {
      model: { type: 'string', description: '协作模型的名字或 id，留空用第一个' },
      prompt: { type: 'string', required: true, description: '要交给它的完整任务描述' },
      kind: { type: 'string', description: 'chat（默认，返回文字）或 image（生成图片）' }
    },
    output: {
      schema: { type: 'object', additionalProperties: true, properties: {} },
      render: (_args, value) => [{ type: 'text', text: String(value?.text || value?.error || '') }]
    },
    timeoutMs: 240_000,
    isConcurrencySafe: () => true,
    async execute(args) {
      const current = getCfg()
      if (!current.enabled) return { ok: false, error: '协作模型已在设置里关闭' }
      if (!windowState.open) {
        return {
          ok: false,
          error: '协作小窗现在没打开。请先让用户点输入框旁边的「协作」按钮把窗口打开，再重新转交；这样用户才能看到提示词和结果。'
        }
      }
      const model = pickModel(current, args?.model)
      const prompt = String(args?.prompt || '').trim()
      if (!prompt) return { ok: false, error: 'prompt 是空的' }

      const kind = args?.kind === 'image' ? 'image' : 'chat'
      const modelName = model.name || model.model

      // 记一笔：小窗里就能看到这条提示词
      const recId = transcript.add({ source: 'main', modelName, prompt, kind, status: 'pending' })

      // 参与度高：先停在小窗里等用户点「发送」
      if (current.involvement === 'high') {
        transcript.patch(recId, { status: 'waiting' })
        const verdict = await pending.ask({ prompt, modelName, recId })
        if (!verdict.allow) {
          transcript.patch(recId, { status: 'rejected' })
          return {
            ok: false,
            error: verdict.timeout
              ? '用户一直没有在协作小窗里确认，这单取消了。'
              : '用户在小窗里点了「不用了」，这单取消。'
          }
        }
      }

      transcript.patch(recId, { status: 'running' })

      try {
        if (kind === 'image') {
          const img = await imageOnce(model, prompt)
          const dataUrl = `data:${img.mime};base64,${img.b64}`
          transcript.patch(recId, { status: 'done', image: dataUrl, text: '图片已生成' })
          return {
            ok: true,
            kind: 'image',
            model: modelName,
            text: '图片已生成并显示在协作小窗里。',
            imageShown: true
          }
        }

        const text = await chatOnce(model, [{ role: 'user', content: prompt }])
        transcript.patch(recId, { status: 'done', text })
        return { ok: true, kind: 'chat', model: modelName, text }
      } catch (err) {
        const msg = String(err?.message || err)
        transcript.patch(recId, { status: 'error', error: msg })
        return { ok: false, error: `协作调用失败：${msg}` }
      }
    }
  }, {
    // 小窗关着的时候，这个工具对模型不可见
    when: () => windowState.open
  })
}