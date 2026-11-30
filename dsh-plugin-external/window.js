/* 独立窗口里的协作聊天界面（原生 DOM，不依赖 React 和 DSH 主题） */
const BASE = location.protocol.startsWith('http') ? '' : 'http://127.0.0.1:47823'
const params = new URLSearchParams(location.search)
document.documentElement.dataset.theme = params.get('theme') === 'dark' ? 'dark' : 'light'

const app = document.getElementById('app')
const state = {
  models: [],
  involvement: 'high',
  modelId: '',
  msgs: [],
  busy: false,
  view: 'chat',     // 'chat' | 'cfg'
  pending: null,
  err: ''
}

async function api(pathname, body) {
  const res = await fetch(BASE + pathname, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body)
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status))
  return data
}

const el = (tag, props = {}, ...kids) => {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v
    else if (k === 'text') node.textContent = v
    else if (k.startsWith('on')) node.addEventListener(k.slice(2).toLowerCase(), v)
    else node.setAttribute(k, v)
  }
  for (const kid of kids.flat()) {
    if (kid == null) continue
    node.append(typeof kid === 'string' ? document.createTextNode(kid) : kid)
  }
  return node
}

function currentModel() {
  return state.models.find(m => m.id === state.modelId) || state.models[0] || null
}

// ───────────────────────── 渲染

function render() {
  app.replaceChildren(state.view === 'cfg' ? renderCfg() : renderChat())
}

function renderHead(withBack) {
  const kids = []
  if (withBack) kids.push(el('button', { class: 'icon-btn back', title: '回到对话', onclick: () => { state.view = 'chat'; render() } }, '←'))
  kids.push(el('span', { class: 'title' }, withBack ? '协作设置' : '协作模型'))
  if (!withBack) {
    kids.push(el('span', { class: 'sub' }, state.involvement === 'low' ? '低参与 · 自动发送' : '高参与 · 先确认'))
    kids.push(el('button', {
      class: 'icon-btn', title: '模型管理', style: 'margin-left:auto',
      onclick: () => { state.view = 'cfg'; render() }
    }, '⚙'))
  }
  return el('div', { class: 'head' }, kids)
}

function renderChat() {
  const wrap = el('div', { style: 'display:flex;flex-direction:column;height:100%' })
  wrap.append(renderHead(false))

  const body = el('div', { class: 'body' })
  if (!state.models.length) {
    body.append(el('div', { class: 'empty' }, '还没有配置协作模型。',
      el('br'), '点右上角 ⚙ 添加一个（Base URL + API Key + 模型名）。'))
  } else if (!state.msgs.length) {
    body.append(el('div', { class: 'empty' },
      `在这里直接和「${currentModel()?.name || '协作'}」对话。`,
      el('br'), '主对话里的模型也可以通过 ask_external_model 把任务转给它。'))
  } else {
    for (const m of state.msgs) {
      const item = el('div', { class: 'msg' + (m.role === 'user' ? ' me' : '') },
        el('span', { class: 'who' }, m.role === 'user' ? '你' : (currentModel()?.name || '协作')))
      if (m.image) item.append(el('img', { src: m.image, alt: '' }))
      else item.append(el('div', { class: 'text' }, m.text))
      body.append(item)
    }
    if (state.err) body.append(el('div', { class: 'err' }, state.err))
    queueMicrotask(() => { body.scrollTop = body.scrollHeight })
  }
  wrap.append(body)

  if (state.pending) {
    const p = state.pending
    wrap.append(el('div', { class: 'pending' },
      el('div', { class: 'ttl' }, `主对话想把这个任务转给「${p.modelName || '协作'}」`),
      el('div', { class: 'text' }, p.prompt),
      el('div', { class: 'row' },
        el('button', { class: 'send', onclick: () => approve(true) }, '发送'),
        el('button', { class: 'ghost', onclick: () => approve(false) }, '不用了'))))
  }

  const foot = el('div', { class: 'foot' })
  if (state.models.length > 1) {
    const sel = el('select', { class: 'sel', onchange: e => { state.modelId = e.target.value; render() } })
    for (const m of state.models) {
      const opt = el('option', { value: m.id }, m.name + (m.imageModel ? ' · 可绘图' : ''))
      if (m.id === currentModel()?.id) opt.selected = true
      sel.append(opt)
    }
    foot.append(sel)
  }
  const ta = el('textarea', {
    class: 'input', placeholder: '把任务交给它，例如：画一张赞美生命的封面图'
  })
  ta.value = state.draft || ''
  ta.addEventListener('input', () => { state.draft = ta.value })
  ta.addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() }
  })
  foot.append(ta, el('div', { class: 'row' },
    el('button', { class: 'send', disabled: state.busy ? 'disabled' : null, onclick: () => send() },
      state.busy ? '等待回复…' : '发送'),
    el('span', { class: 'hint' }, 'Ctrl+Enter 发送')))
  wrap.append(foot)
  return wrap
}

function renderCfg() {
  const wrap = el('div', { style: 'display:flex;flex-direction:column;height:100%' })
  wrap.append(renderHead(true))

  const cfg = el('div', { class: 'cfg' })

  // 参与强度
  cfg.append(el('div', { class: 'card' },
    el('div', { class: 'card-h' }, '用户参与强度'),
    el('div', { class: 'hint' }, '低：主对话要把任务转出去时直接发，不打扰你'),
    el('div', { class: 'row' },
      el('button', {
        class: 'ghost',
        style: state.involvement === 'low' ? 'border-color:var(--accent);color:var(--accent)' : null,
        onclick: () => setInvolvement('low')
      }, '低 · 自动发送'),
      el('button', {
        class: 'ghost',
        style: state.involvement === 'high' ? 'border-color:var(--accent);color:var(--accent)' : null,
        onclick: () => setInvolvement('high')
      }, '高 · 先问我'))))

  // 已有模型
  for (const m of state.models) {
    cfg.append(el('div', { class: 'card' },
      el('div', { class: 'card-h' }, m.name,
        el('button', {
          class: 'icon-btn', title: '删除', style: 'margin-left:auto',
          onclick: () => removeModel(m.id)
        }, '×')),
      el('div', { class: 'hint' }, `${m.model} · ${m.baseUrl}`),
      m.imageModel ? el('div', { class: 'hint' }, '绘图：' + m.imageModel) : null))
  }

  // 添加模型
  const draft = state.newModel || (state.newModel = { name: '', baseUrl: '', apiKey: '', model: '', imageModel: '' })
  const field = (label, key, placeholder, type) => {
    const input = el('input', { placeholder, type: type || 'text' })
    input.value = draft[key] || ''
    input.addEventListener('input', () => { draft[key] = input.value })
    return el('div', { class: 'field' }, el('label', {}, label), input)
  }
  cfg.append(el('div', { class: 'card' },
    el('div', { class: 'card-h' }, '添加模型'),
    field('名字', 'name', '千问'),
    field('Base URL', 'baseUrl', 'https://…/compatible-mode/v1'),
    field('API Key', 'apiKey', 'sk-…', 'password'),
    field('对话模型名', 'model', 'qwen-plus'),
    field('绘图模型名（可留空）', 'imageModel', 'qwen-image-3.0'),
    state.err ? el('div', { class: 'err' }, state.err) : null,
    el('button', { class: 'send', onclick: addModel }, '添加')))

  cfg.append(el('button', {
    class: 'ghost', style: 'height:32px',
    onclick: () => { state.view = 'chat'; render() }
  }, '完成，回到对话'))

  wrap.append(cfg)
  return wrap
}

// ───────────────────────── 动作

async function loadState() {
  const s = await api('/state')
  state.models = s.models || []
  state.involvement = s.involvement
  if (!state.modelId && state.models.length) state.modelId = state.models[0].id
  render()
}

async function send() {
  const prompt = String(state.draft || '').trim()
  const model = currentModel()
  if (!prompt || !model || state.busy) return
  state.err = ''
  state.busy = true
  state.draft = ''
  state.msgs.push({ role: 'user', text: prompt })
  render()
  try {
    const isImage = /画|图片|插图|封面|生成图|image/i.test(prompt) && (model.imageModel || model.kind === 'image')
    const r = isImage
      ? await api('/image', { modelId: model.id, prompt })
      : await api('/chat', { modelId: model.id, prompt, history: state.msgs.filter(x => !x.image).slice(-8) })
    state.msgs.push(r.image
      ? { role: 'model', text: '（图片）', image: r.image }
      : { role: 'model', text: r.text })
  } catch (e) {
    state.err = e.message
    state.msgs.push({ role: 'model', text: '（失败）' + e.message })
  } finally {
    state.busy = false
    render()
  }
}

async function approve(allow) {
  const item = state.pending
  state.pending = null
  try {
    await api('/approve', { id: item.id, allow })
    if (allow) state.msgs.push({ role: 'user', text: item.prompt }, { role: 'model', text: '已放行，正在处理…' })
  } catch (e) { state.err = e.message }
  render()
}

async function setInvolvement(v) {
  try { await api('/config', { involvement: v }); await loadState() } catch (e) { state.err = e.message; render() }
}

async function addModel() {
  const d = state.newModel
  if (!d.name || !d.baseUrl || !d.model) { state.err = '名称、Base URL、模型名都要填'; render(); return }
  try {
    await api('/models/add', { model: { ...d, id: 'm' + Date.now().toString(36) } })
    state.newModel = null
    state.err = ''
    await loadState()
  } catch (e) { state.err = e.message; render() }
}

async function removeModel(id) {
  if (!confirm('删掉这个模型？')) return
  try { await api('/models/remove', { id }); await loadState() } catch (e) { state.err = e.message; render() }
}

// ───────────────────────── 启动

loadState().catch(e => { state.err = '连不上协作服务：' + e.message; render() })

// 主对话发起的待放行任务
setInterval(async () => {
  try {
    const r = await api('/pending')
    const next = r.item || null
    const changed = (next?.id || '') !== (state.pending?.id || '')
    state.pending = next
    if (changed) render()
  } catch {}
}, 1500)