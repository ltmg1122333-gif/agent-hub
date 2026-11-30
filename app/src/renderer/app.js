'use strict'

const $ = (s, r = document) => r.querySelector(s)
const $$ = (s, r = document) => [...r.querySelectorAll(s)]
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const now = (t) => new Date(t || Date.now()).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })

// ─────────────────────────────── 轻量 Markdown（先转义再替换，所以产出一定安全）

function mdInline(s) {
  return s
    .replace(/`([^`]+)`/g, '<code class="md-inline">$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
}

function mdToHtml(text) {
  const src = String(text ?? '')
  const lines = esc(src).split('\n')
  const out = []
  let inCode = false
  let codeBuf = []
  let listBuf = []
  let listType = null

  const flushList = () => {
    if (!listBuf.length) return
    out.push(`<${listType}>${listBuf.join('')}</${listType}>`)
    listBuf = []
    listType = null
  }

  for (const line of lines) {
    if (/^\s*```/.test(line)) {
      if (inCode) {
        out.push(`<pre class="md-code"><code>${codeBuf.join('\n')}</code></pre>`)
        codeBuf = []
        inCode = false
      } else {
        flushList()
        inCode = true
      }
      continue
    }
    if (inCode) { codeBuf.push(line); continue }
    if (!line.trim()) { flushList(); continue }

    const h = line.match(/^(#{1,6})\s+(.*)$/)
    if (h) { flushList(); out.push(`<div class="md-h md-h${h[1].length}">${mdInline(h[2])}</div>`); continue }

    const ul = line.match(/^\s*[-*+]\s+(.*)$/)
    if (ul) {
      if (listType && listType !== 'ul') flushList()
      listType = 'ul'
      listBuf.push(`<li>${mdInline(ul[1])}</li>`)
      continue
    }

    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (ol) {
      if (listType && listType !== 'ol') flushList()
      listType = 'ol'
      listBuf.push(`<li>${mdInline(ol[1])}</li>`)
      continue
    }

    if (/^\s*([-*_])\s*\1\s*\1[\s\1]*$/.test(line)) { flushList(); out.push('<hr class="md-hr"/>'); continue }

    const q = line.match(/^\s*&gt;\s?(.*)$/)
    if (q) { flushList(); out.push(`<blockquote>${mdInline(q[1])}</blockquote>`); continue }

    flushList()
    out.push(`<div class="md-p">${mdInline(line)}</div>`)
  }

  if (inCode && codeBuf.length) out.push(`<pre class="md-code"><code>${codeBuf.join('\n')}</code></pre>`)
  flushList()
  return out.join('')
}

const state = {
  cfg: { providers: [], agents: [], workspace: '', maxSteps: 14, temperature: 0.7 },
  roster: [],
  selected: new Set(),
  ws: '',
  workspaces: [],
  activeWsId: '',
  snaps: [],
  snapKind: 'none',
  snapReason: '',
  draft: null
}

const chat = () => $('#chat')
const byId = (id) => state.roster.find(a => a.id === id)
const dot = (a) => `<span class="d" style="background:${a.color}"></span>`

// ─────────────────────────────── 主题（白天 / 夜晚）

const THEME_KEY = 'hub-theme'

function applyTheme(theme) {
  const t = theme === 'light' ? 'light' : 'dark'
  document.documentElement.dataset.theme = t
  const btn = $('#btnTheme')
  if (btn) {
    // 按钮显示「点它会切到哪个」，避免歧义
    btn.textContent = t === 'light' ? '夜晚' : '白天'
    btn.title = t === 'light' ? '切换到夜晚模式' : '切换到白天模式'
  }
  try { localStorage.setItem(THEME_KEY, t) } catch {}
  if (window.hub?.theme) window.hub.theme(t)
}

function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark'
}

// 页面一加载就先定主题，避免先闪一下深色
applyTheme((() => { try { return localStorage.getItem(THEME_KEY) || 'dark' } catch { return 'dark' } })())

const STATUS_TEXT = { idle: '空闲', running: '干活中', paused: '已暂停', waiting: '等你拍板' }

// ─────────────────────────────── 启动

async function init() {
  try {
    const { config, state: st, logs } = await window.hub.init()
    state.cfg = config
    applyState(st)
    restoreSelection()   // 先算出默认选中，再渲染，否则选择框会是空的
    renderAll()
    if (logs && logs.length) replay(logs)
    else showWelcome()
    refreshSnaps()
    initCols()
    bindUI()
    window.hub.onEvent(onEvent)
  } catch (err) {
    console.error(err)
    document.body.innerHTML = '<pre style="padding:40px;color:#ff6b8b">初始化失败：' + esc(err.message) + '</pre>'
  }
}

function applyState(st) {
  state.roster = st.roster || []
  state.ws = st.workspace || ''
  state.rootWs = st.rootWorkspace || ''
  state.workspaces = st.workspaces || []
  state.activeWsId = st.activeWsId || ''
  state.snapshots = st.snapshots || []
}

function activeWorkspace() {
  return state.workspaces.find(w => w.id === state.activeWsId) || null
}

function restoreSelection() {
  let saved = []
  try { saved = JSON.parse(localStorage.getItem('lastTargets') || '[]') } catch {}
  const valid = saved.filter(id => state.roster.some(a => a.id === id))
  const ids = valid.length ? valid : (state.roster[0] ? [state.roster[0].id] : [])
  state.selected = new Set(ids)
  $('#mode').value = localStorage.getItem('mode') || 'parallel'
}

function renderAll() {
  renderWorkspaces()
  renderMembers()
  renderTargets()
  renderStatus()
  renderSnaps()
  renderComputerBtn()
  const active = activeWorkspace()
  $('#wsPath').textContent = active ? `📁 ${active.name}` : shortenPath(state.ws)
  $('#wsPath').title = state.ws
}

/** 输入框右上角那个「电脑控制」开关 */
function renderComputerBtn() {
  const btn = $('#btnComputer')
  if (!btn) return
  const on = !!state.cfg.computerUse
  btn.classList.toggle('on', on)
  btn.querySelector('.ctl-text').textContent = on ? '电脑控制 · 开' : '电脑控制'
  btn.title = on
    ? 'AI 现在可以截屏并操作鼠标键盘 —— 点一下关掉'
    : '点一下允许 AI 截屏并操作这台电脑'
}

async function toggleComputer() {
  // 关闭：直接关，不需要拦
  if (state.cfg.computerUse) {
    const r = await window.hub.toggleComputer(false)
    if (!r?.ok) { toast('切换失败'); return }
    state.cfg.computerUse = false
    renderComputerBtn()
    toast('电脑控制已关闭')
    return
  }
  // 开启：先让用户看风险
  $('#modalRisk').hidden = false
}

async function enableComputer() {
  $('#modalRisk').hidden = true
  const r = await window.hub.toggleComputer(true)
  if (!r?.ok) { toast('开启失败'); return }
  state.cfg.computerUse = true
  renderComputerBtn()
  toast('电脑控制已开启 · 用完记得关')
}

// ─────────────────────────────── 左栏：工作区

function renderWorkspaces() {
  const box = $('#wsList')
  if (!state.workspaces.length) {
    box.innerHTML = '<div class="empty-hint">还没有工作区</div>'
    return
  }
  box.innerHTML = state.workspaces.map(w => `
    <div class="member ws-item ${w.id === state.activeWsId ? 'active' : ''}" data-ws="${w.id}" title="${esc(w.path)}">
      <span class="nm">${esc(w.name)}</span>
      <button class="kill" style="opacity:1" data-del-ws="${w.id}" title="从列表移除（不删文件夹）">×</button>
    </div>`).join('')

  $$('#wsList [data-ws]').forEach(el => {
    el.onclick = async (ev) => {
      if (ev.target.dataset.delWs) return
      const id = el.dataset.ws
      if (id === state.activeWsId) return
      const r = await window.hub.switchWs({ id })
      if (!r.ok && r.error) toast(r.error)
    }
  })
  $$('#wsList [data-del-ws]').forEach(b => {
    b.onclick = async (ev) => {
      ev.stopPropagation()
      const w = state.workspaces.find(x => x.id === b.dataset.delWs)
      if (!w) return
      if (!confirm(`把「${w.name}」从侧栏移除？\n\n文件夹本身和里面的文件都不会被删除。`)) return
      const r = await window.hub.removeWs({ id: b.dataset.delWs })
      if (!r.ok) toast(r.error || '至少保留一个工作区')
    }
  })
}

function shortenPath(p) {
  if (!p) return '工作区'
  const parts = p.split(/[\\/]/).filter(Boolean)
  return parts.length <= 3 ? p : '…\\' + parts.slice(-2).join('\\')
}

// ─────────────────────────────── 左栏：成员

function renderMembers() {
  $('#memberList').innerHTML = state.roster.length
    ? state.roster.map(a => `
      <div class="member" data-id="${a.id}">
        <span class="dot ${a.status === 'running' ? 'busy' : ''}" style="background:${a.color}"></span>
        <span class="nm">${esc(a.name)}</span>
        <span class="st">${STATUS_TEXT[a.status] || a.status}</span>
        <button class="kill" data-stop="${a.id}" title="停止这个成员">■</button>
      </div>`).join('')
    : '<div class="empty-hint">还没有成员。<br>点右上角「设置」添加。</div>'

  $$('#memberList .kill').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); window.hub.stop({ agentId: b.dataset.stop }) }
  })
}

// ─────────────────────────────── 底部：@ 选择框

function renderTargets() {
  const box = $('#targets')
  box.innerHTML = ''
  state.roster.forEach(a => {
    const b = document.createElement('button')
    b.className = 'chip' + (state.selected.has(a.id) ? ' on' : '')
    b.dataset.t = a.id
    b.innerHTML = dot(a) + esc(a.name) +
      (a.status !== 'idle' ? `<span style="font-size:10px;color:var(--warn)">●</span>` : '')
    b.onclick = () => {
      if (state.selected.has(a.id)) state.selected.delete(a.id)
      else state.selected.add(a.id)
      renderTargets()
    }
    box.appendChild(b)
  })
  $('#mode').style.display = state.selected.size > 1 ? '' : 'none'
  updateSendBtn()
}

function updateSendBtn() {
  const has = state.selected.size > 0 && $('#input').value.trim().length > 0
  $('#send').disabled = !has
}

// ─────────────────────────────── 右栏：运行状态

function renderStatus() {
  const busy = state.roster.filter(a => a.status !== 'idle')
  $('#statusList').innerHTML = busy.length
    ? busy.map(a => `
      <div class="stat-item ${a.status === 'paused' ? 'paused' : a.status === 'waiting' ? 'waiting' : ''}">
        <div class="nm" style="color:${a.color}">${esc(a.name)}</div>
        <div class="ln">${STATUS_TEXT[a.status]}</div>
        <div class="ln" style="color:var(--dim);font-size:10.5px">${esc(a.model || '')}</div>
      </div>`).join('')
    : '<div class="empty-hint">全部空闲</div>'
}

// ─────────────────────────────── 左栏：存档点

function renderSnaps() {
  const box = $('#snapList')

  if (state.snapKind === 'none') {
    box.innerHTML = `<div class="empty-hint">文件快照不可用${state.snapReason ? '：' + esc(state.snapReason) : ''}</div>`
    return
  }
  if (!state.snaps.length) {
    box.innerHTML = '<div class="empty-hint">还没有历史<br>成员一改文件就会自动记一笔</div>'
    return
  }

  box.innerHTML = state.snaps.map(s => {
    const t = new Date(s.at).toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit' })
    const label = s.label.length > 16 ? s.label.slice(0, 16) + '…' : s.label
    return `<div class="member" title="${esc(s.label)}">
      <span class="nm" style="font-size:11.5px"><span style="color:var(--dim);font-size:10px">${t}</span> ${esc(label)}</span>
      <button class="kill" style="opacity:1;color:var(--accent)" data-restore="${s.sha}" title="把工作区文件回滚到这一步">↺</button>
    </div>`
  }).join('')

  $$('#snapList [data-restore]').forEach(b => {
    b.onclick = async () => {
      const s = state.snaps.find(x => x.sha === b.dataset.restore)
      if (!s) return
      if (!confirm(`把工作区文件回滚到「${s.label}」？\n\n这一步之后的所有改动都会被丢弃，新增的文件也会被删掉。\n（对话不受影响）`)) return
      const r = await window.hub.snapRestore({ sha: b.dataset.restore })
      if (!r.ok) { toast('回滚失败：' + r.error); return }
      state.snaps = r.list || []
      renderSnaps()
      toast(`文件已回滚到 ${new Date(s.at).toLocaleTimeString('zh-CN', { hour12: false })}`)
    }
  })
}

async function refreshSnaps() {
  try {
    const r = await window.hub.snapList()
    if (r.ok) {
      state.snaps = r.list || []
      if (r.state) { state.snapKind = r.state.kind; state.snapReason = r.state.reason || '' }
    }
  } catch {}
  renderSnaps()
}

// ─────────────────────────────── 消息渲染

function addUser(text) {
  const el = document.createElement('div')
  el.className = 'msg user'
  el.innerHTML = `<div class="head"><span class="who">你</span><span class="time">${now()}</span></div>
    <div class="body">${esc(text)}</div>`
  chat().appendChild(el)
  scrollDown()
}

function addAgent(m) {
  const a = byId(m.agentId)
  const nm = m.agentName || a?.name || '成员'
  const col = a?.color || '#8b96a8'

  // 就是用户刚才那句话，不重复铺整块，只标一下路由结果
  if (m.role === 'task' && m.echo) {
    const tag = document.createElement('div')
    tag.className = 'route-tag'
    tag.innerHTML = `<span style="color:${col}">${esc(nm)}</span> 接下了这个任务`
    chat().appendChild(tag)
    scrollDown()
    return
  }

  const el = document.createElement('div')
  el.className = 'msg agent' + (m.role === 'task' ? ' task' : '')
  el.innerHTML = `
    <div class="head">
      <span class="who" style="color:${col}">${esc(nm)}</span>
      <span class="time">${now(m.at)}</span>
      ${m.role === 'task' ? '<span class="tag">交接进来的任务</span>' : ''}
    </div>
    <div class="body">${m.role === 'task' ? esc(m.text) : mdToHtml(m.text)}</div>`
  chat().appendChild(el)
  scrollDown()
}

function addTool(e, done) {
  if (!done) {
    const el = document.createElement('div')
    el.className = 'tool'
    el.dataset.call = e.callId || ''
    el.innerHTML = `<div class="tl"><span class="tn">${esc(e.name)}</span><span class="br">${esc(e.brief)}</span><span class="st">…</span></div><div class="out"></div>`
    el.onclick = () => el.classList.toggle('open')
    chat().appendChild(el)
  } else {
    const el = chat().querySelector(`.tool[data-call="${e.callId}"]`)
    if (el) {
      el.querySelector('.st').innerHTML = e.ok ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>'
      el.querySelector('.out').textContent = e.text || ''

      // 画出来的图直接显示在消息流里
      const m = e.ok ? String(e.text || '').match(/保存为\s+(\S+\.(?:png|jpe?g|webp|gif))/i) : null
      if (m) {
        window.hub.readImage({ name: m[1] }).then(r => {
          if (!r.ok) return
          const img = document.createElement('img')
          img.className = 'thumb'
          img.src = r.url
          img.title = '点击查看大图'
          img.onclick = (ev) => { ev.stopPropagation(); showBigImage(r.url, m[1]) }
          el.appendChild(img)
        }).catch(() => {})
      }
    }
  }
  scrollDown()
}

function addSys(text, cls = '') {
  const el = document.createElement('div')
  el.className = 'sys ' + cls
  el.textContent = text
  chat().appendChild(el)
  scrollDown()
}

function addHandoff(e) {
  const el = document.createElement('div')
  el.className = 'handoff'
  el.innerHTML = `🔗 <b>${esc(e.fromName)}</b> 把后续交给了 <b>${esc(e.toName)}</b>
    ${e.note ? `<span style="color:var(--dim)">· ${esc(e.note.slice(0, 80))}</span>` : ''}`
  chat().appendChild(el)
  scrollDown()
}

function addCheckpoint(e) {
  const a = byId(e.agentId)
  const where = e.site === 'tool'
    ? `「执行 ${e.detail}${e.brief ? ' · ' + e.brief : ''}」前`
    : '「开始下一步思考」前'
  const el = document.createElement('div')
  el.className = 'card checkpoint'
  el.innerHTML = `
    <div class="card-h">⚠ ${esc(a?.name || '成员')} 在${esc(where)}停住了</div>
    <div class="card-b">
      <span class="k">当前进度</span>
      <div class="v">${esc(e.progress)}</div>
      <span class="k">你要它改的</span>
      <div class="v" style="color:var(--warn)">${esc(e.pending)}</div>
      <input class="extra" placeholder="要补充或改写吗？留空则直接用上面这句" />
      <div class="btns">
        <button class="btn-s pri" data-act="continue">继续，按新要求做</button>
        <button class="btn-s" data-act="rollback">回滚重做上一轮</button>
        <button class="btn-s" data-act="discard">丢弃这条插话</button>
        <button class="btn-s danger" data-act="stop">整个停掉</button>
      </div>
    </div>`
  el.querySelectorAll('button[data-act]').forEach(btn => {
    btn.onclick = async () => {
      const text = el.querySelector('.extra')?.value.trim() || ''
      const label = { continue: '继续', rollback: '回滚重做', discard: '丢弃', stop: '停止' }[btn.dataset.act]
      el.classList.add('done')
      el.querySelector('.card-b').innerHTML =
        `<div class="resolved">你的处置：${esc(label)}${text ? ' · 补充「' + esc(text) + '」' : ''}</div>`
      await window.hub.resolve({ agentId: e.agentId, action: btn.dataset.act, text })
    }
  })
  el.querySelector('.extra')?.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); el.querySelector('[data-act="continue"]').click() }
  })
  chat().appendChild(el)
  scrollDown(true)
}

function addDecision(e) {
  const a = byId(e.agentId)
  const el = document.createElement('div')
  el.className = 'card decision'
  const opts = (e.options || []).map((o, i) =>
    `<button class="btn-s" data-opt="${esc(o)}">${i + 1}. ${esc(o)}</button>`).join('')
  el.innerHTML = `
    <div class="card-h">◈ ${esc(a?.name || '成员')} 需要你拍板</div>
    <div class="card-b">
      <div class="v">${esc(e.question)}</div>
      ${opts ? `<div class="btns">${opts}</div>` : ''}
      <input class="extra" placeholder="或直接输入你的决定，回车确认" style="margin-top:9px" />
    </div>`
  const submit = async (value) => {
    el.classList.add('done')
    el.querySelector('.card-b').innerHTML = `<div class="resolved">你的决定：${esc(value)}</div>`
    await window.hub.answer({ agentId: e.agentId, value })
  }
  el.querySelectorAll('button[data-opt]').forEach(b => { b.onclick = () => submit(b.dataset.opt) })
  const inp = el.querySelector('.extra')
  inp.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.shiftKey && inp.value.trim()) { ev.preventDefault(); submit(inp.value.trim()) }
  })
  chat().appendChild(el)
  scrollDown(true)
}

function addConfirm(e) {
  const a = byId(e.agentId)
  const el = document.createElement('div')
  el.className = 'card confirm'
  el.innerHTML = `
    <div class="card-h">⚠ ${esc(a?.name || '成员')} 想执行一条命令</div>
    <div class="card-b">
      <pre class="cmd">${esc(e.command || '')}</pre>
      <div class="btns">
        <button class="btn-s pri" data-allow="1">允许执行</button>
        <button class="btn-s danger" data-allow="0">拒绝</button>
      </div>
    </div>`
  el.querySelectorAll('button[data-allow]').forEach(btn => {
    btn.onclick = async () => {
      const allow = btn.dataset.allow === '1'
      el.classList.add('done')
      el.querySelector('.card-b').innerHTML =
        `<div class="resolved">${allow ? '已允许执行' : '已拒绝'}</div>`
      await window.hub.confirm({ agentId: e.agentId, allow })
    }
  })
  chat().appendChild(el)
  scrollDown(true)
}

function scrollDown(force) {
  const w = $('#chatWrap')
  if (!w) return
  const near = w.scrollHeight - w.scrollTop - w.clientHeight < 180
  if (force || near) requestAnimationFrame(() => { w.scrollTop = w.scrollHeight })
}

function showWelcome() {
  chat().innerHTML = `<div class="welcome">
    <div class="welcome-t">多 Agent 群聊协作平台</div>
    <div class="welcome-s">@ 选择接收对象 → 派活 → 随时插话叫停</div>
    <div class="welcome-hint">
      左栏可以新建和切换工作区，成员所有产物都落在当前工作区里。<br />
      点右上角「设置」填 API；填好后选个成员，输入任务回车发送。<br />
      它干活的任何时刻，直接打字插话 —— 会在它的下一个检查点停住。
    </div>
  </div>`
}

function showBigImage(url, name) {
  const modal = $('#modalImg')
  if (!modal) return
  $('#bigImg').src = url
  $('#bigName').textContent = name || ''
  modal.hidden = false
}

// 切换工作区时，把该工作区的历史消息重新画出来
const REPLAY_TYPES = new Set(['user_echo', 'user_msg', 'agent_msg', 'agent_say', 'tool_start', 'tool_end', 'handoff', 'system', 'error'])

function replay(logs) {
  chat().innerHTML = ''
  for (const e of logs || []) {
    if (!REPLAY_TYPES.has(e.type)) continue
    switch (e.type) {
      case 'user_echo':
      case 'user_msg': addUser(e.text); break
      case 'agent_msg':
      case 'agent_say': addAgent(e); break
      case 'tool_start': addTool(e, false); break
      case 'tool_end': addTool(e, true); break
      case 'handoff': addHandoff(e); break
      case 'error': addSys(e.text, 'err'); break
      case 'system': addSys(e.text); break
    }
  }
  if (!chat().children.length) showWelcome()
  scrollDown(true)
}

// ─────────────────────────────── 事件

function onEvent(e) {
  switch (e.type) {
    case 'user_echo': addUser(e.text); break
    case 'agent_msg': addAgent(e); break
    case 'agent_say': addAgent({ agentId: e.agentId, text: e.text, at: e.at }); break
    case 'agent_status': {
      const a = byId(e.agentId)
      if (a) a.status = e.status
      renderMembers(); renderStatus(); renderTargets()
      break
    }
    case 'tool_start': addTool(e, false); break
    case 'tool_end': addTool(e, true); break
    case 'checkpoint': addCheckpoint(e); break
    case 'decision': addDecision(e); break
    case 'confirm': addConfirm(e); break
    case 'handoff': addHandoff(e); break
    case 'system': addSys(e.text, e.agentId ? '' : ''); break
    case 'error': addSys(e.text, 'err'); break
    case 'queued': toast(`「${byId(e.agentId)?.name || ''}」正在干活，插话已排队，会在下一个检查点送到`); break
    case 'snapshot': state.snapshots.push(e.snapshot); renderSnaps(); break
    case 'snap_added': refreshSnaps(); break
    case 'snap_state': {
      state.snapKind = e.kind
      state.snapReason = e.reason || ''
      renderSnaps()
      break
    }
    case 'workspaces': {
      state.workspaces = e.workspaces || []
      renderWorkspaces()
      break
    }
    case 'ws_switch': {
      applyState(e.state)
      replay(e.logs)
      renderAll()
      refreshSnaps()
      toast(`已切换到工作区「${e.name}」`)
      break
    }
    case 'reset': {
      if (e.state) applyState(e.state)
      chat().innerHTML = ''
      showWelcome()
      state.snapshots = []
      state.roster.forEach(a => { a.status = 'idle' })
      renderAll()
      toast('当前工作区的对话已清空，文件都还在')
      break
    }
    default: break
  }
}

// ─────────────────────────────── 发送

async function doSend() {
  const input = $('#input')
  const text = input.value.trim()
  if (!text || !state.selected.size) return
  const targets = [...state.selected]
  localStorage.setItem('lastTargets', JSON.stringify(targets))
  localStorage.setItem('mode', $('#mode').value)
  input.value = ''
  input.style.height = ''
  updateSendBtn()
  await window.hub.send({ targets, mode: $('#mode').value, text })
}

// ─────────────────────────────── 左右栏宽度（可拖拽 + 复位）

const COL_CFG = {
  left: { key: 'hub-col-left', def: 190, min: 150, max: 420, varName: '--wl' },
  right: { key: 'hub-col-right', def: 176, min: 120, max: 360, varName: '--wr' }
}

function colWidth(side) {
  const el = side === 'left' ? $('#members') : $('#status')
  return el ? el.getBoundingClientRect().width : COL_CFG[side].def
}

function applyColWidth(side, w) {
  const cfg = COL_CFG[side]
  const v = Math.max(cfg.min, Math.min(cfg.max, Math.round(w)))
  document.documentElement.style.setProperty(cfg.varName, v + 'px')
  return v
}

function savedCol(side) {
  try {
    const n = Number(localStorage.getItem(COL_CFG[side].key) || 0)
    return n > 0 ? n : null
  } catch { return null }
}

function updateResetBtn() {
  const btn = $('#btnResetCols')
  if (!btn) return
  const changed = ['left', 'right'].some(side => {
    const v = savedCol(side)
    return v !== null && Math.abs(v - COL_CFG[side].def) > 1
  })
  btn.hidden = !changed
}

function resetCols() {
  for (const side of ['left', 'right']) {
    const cfg = COL_CFG[side]
    document.documentElement.style.setProperty(cfg.varName, cfg.def + 'px')
    try { localStorage.removeItem(cfg.key) } catch {}
  }
  updateResetBtn()
}

function initCols() {
  for (const side of ['left', 'right']) {
    const v = savedCol(side)
    if (v) applyColWidth(side, v)
  }
  updateResetBtn()

  let drag = null

  $$('.resizer').forEach(el => {
    el.onmousedown = (e) => {
      const side = el.dataset.side
      drag = { side, x0: e.clientX, w0: colWidth(side), el }
      el.classList.add('dragging')
      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      e.preventDefault()
    }
    el.ondblclick = () => resetCols()
  })

  const endDrag = () => {
    if (!drag) return
    try { localStorage.setItem(COL_CFG[drag.side].key, String(Math.round(colWidth(drag.side)))) } catch {}
    drag.el.classList.remove('dragging')
    drag = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    updateResetBtn()
  }

  window.addEventListener('mousemove', (e) => {
    if (!drag) return
    const dx = e.clientX - drag.x0
    applyColWidth(drag.side, drag.side === 'left' ? drag.w0 + dx : drag.w0 - dx)
  })

  window.addEventListener('mouseup', endDrag)
  // 在窗口外松手、或者切走窗口，也要把手柄的高亮收掉
  window.addEventListener('blur', endDrag)
  document.addEventListener('mouseleave', endDrag)

  $('#btnResetCols').onclick = resetCols
}

function bindUI() {
  const input = $('#input')
  input.addEventListener('input', () => { updateSendBtn() })
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend() }
  })
  $('#send').onclick = doSend
  $('#wsPath').onclick = () => window.hub.openFolder(state.ws)
  $('#btnClear').onclick = async () => {
    if (!confirm('开始新对话？\n\n当前对话历史和存档点会清掉，并新建一个工作区文件夹。\n之前任务的产物还在原来的文件夹里，不会被删。')) return
    await window.hub.reset()
  }

  $('#btnSettings').onclick = openSettings
  $('#btnTheme').onclick = () => applyTheme(currentTheme() === 'light' ? 'dark' : 'light')
  $('#btnComputer').onclick = toggleComputer
  $('#doEnableComputer').onclick = enableComputer
  $('#btnSave').onclick = () => {
    $('#snapLabel').value = ''
    $('#modalSnap').hidden = false
    setTimeout(() => $('#snapLabel').focus(), 30)
  }
  $('#doSnap').onclick = async () => {
    const label = $('#snapLabel').value.trim() || ('手动存档 ' + now())
    $('#modalSnap').hidden = true
    const r = await window.hub.snapCommit({ label })
    if (r.ok) {
      state.snaps = r.list || []
      renderSnaps()
      toast(`已存档「${label}」`)
    } else {
      toast('存档失败：' + (r.error || '未知错误'))
    }
  }
  $('#snapLabel').addEventListener('keydown', e => { if (e.key === 'Enter') $('#doSnap').click() })

  // 所有弹窗统一关闭：× / 取消 / 点遮罩 / Esc
  $$('[data-close]').forEach(b => {
    b.onclick = () => closeAllModals()
  })
  $$('.modal').forEach(m => {
    m.addEventListener('click', (e) => { if (e.target === m) closeAllModals() })
  })
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAllModals()
  })
}

function closeAllModals() {
  $$('.modal').forEach(m => { m.hidden = true })
}

function toast(msg) {
  const t = $('#toast')
  t.textContent = msg
  t.classList.add('show')
  clearTimeout(toast._t)
  toast._t = setTimeout(() => t.classList.remove('show'), 2600)
}

// ─────────────────────────────── 设置

function openSettings() {
  state.draft = JSON.parse(JSON.stringify(state.cfg))
  state.draft.providers = state.draft.providers || []
  state.draft.agents = state.draft.agents || []
  renderProvList()
  renderAgentList()
  $('#wsInput').value = state.draft.workspace || state.rootWs || ''
  $('#maxSteps').value = state.draft.maxSteps || 20
  $('#temperature').value = state.draft.temperature ?? 0.7
  if ($('#computerUse')) $('#computerUse').checked = !!state.draft.computerUse
  $('#modalSettings').hidden = false
}

function renderProvList() {
  $('#provList').innerHTML = state.draft.providers.map((p, i) => `
    <div class="item" data-i="${i}">
      <div class="row">
        <span class="fl">名称</span>
        <input class="p-name" value="${esc(p.name)}" placeholder="如 DeepSeek" />
        <button class="del" data-delprov="${i}" title="删除">×</button>
      </div>
      <div class="row">
        <span class="fl">地址</span>
        <input class="p-url" value="${esc(p.baseUrl)}" placeholder="https://api.deepseek.com/v1" />
        <button class="test" data-test="${i}">测试</button>
      </div>
      <div class="row">
        <span class="fl">密钥</span>
        <input class="p-key" type="password" value="${esc(p.apiKey)}" placeholder="sk-…（只存在本机）" />
      </div>
      <div class="row">
        <span class="fl">模型</span>
        <input class="p-models" value="${esc((p.models || []).join(', '))}" placeholder="deepseek-chat, gpt-4o" />
      </div>
      <div class="row">
        <span class="fl">绘图</span>
        <input class="p-image" value="${esc(p.imageModel || '')}" placeholder="图像模型，如 qwen-image-3.0 / dall-e-3（留空=不能画图）" />
      </div>
      <p class="hint" style="margin:2px 0 0 50px">填了才具备画图能力。要求该服务商支持 OpenAI 兼容的 <code>/images/generations</code>，常见填法：百炼填 <code>qwen-image-3.0</code>，OpenAI 填 <code>dall-e-3</code>。</p>
      <div class="row">
        <label class="chk">
          <input type="checkbox" class="p-search" ${p.enableSearch ? 'checked' : ''} />
          联网搜索 <span style="color:var(--dim)">— 勾上后这个成员能真的去检索网页（内置，任何模型都可用）</span>
        </label>
      </div>
    </div>`).join('')

  $$('#provList [data-delprov]').forEach(b => {
    b.onclick = () => { state.draft.providers.splice(+b.dataset.delprov, 1); renderProvList(); renderAgentList() }
  })
  $$('#provList .p-name').forEach(inp => {
    inp.addEventListener('input', () => {
      const id = state.draft.providers[+inp.closest('.item').dataset.i].id
      $$('#agentList .a-prov option').forEach(o => {
        if (o.value === id) o.textContent = inp.value || '未命名通道'
      })
    })
  })
  $$('#provList [data-test]').forEach(b => {
    b.onclick = async () => {
      const it = b.closest('.item')
      const p = {
        baseUrl: it.querySelector('.p-url').value.trim(),
        apiKey: it.querySelector('.p-key').value.trim(),
        model: it.querySelector('.p-models').value.split(',')[0].trim()
      }
      b.textContent = '测试中…'
      b.className = 'test'
      const r = await window.hub.testProvider(p)
      if (r.ok) { b.textContent = `✓ ${r.ms}ms`; b.className = 'test good'; }
      else { b.textContent = '✗ 失败'; b.className = 'test bad'; b.title = r.error || ''; toast('连接失败：' + (r.error || '').slice(0, 120)) }
    }
  })
}

function renderAgentList() {
  const provOpts = (id) => state.draft.providers.map(p =>
    `<option value="${p.id}" ${p.id === id ? 'selected' : ''}>${esc(p.name || '未命名通道')}</option>`).join('')

  $('#agentList').innerHTML = state.draft.agents.map((a, i) => `
    <div class="item" data-i="${i}">
      <div class="row">
        <input class="a-name" value="${esc(a.name)}" placeholder="成员名，如 小蓝" />
        <input class="a-color" type="color" value="${esc(a.color || '#4aa8ff')}" />
        <button class="del" data-delagent="${i}" title="删除">×</button>
      </div>
      <div class="row">
        <select class="a-prov">${provOpts(a.providerId)}</select>
        <input class="a-model" value="${esc(a.model || '')}" placeholder="模型名" />
      </div>
      <div class="row">
        <span class="fl">权限</span>
        <select class="a-perm">
          <option value="read" ${a.permission === 'read' ? 'selected' : ''}>只读 · 只能查资料、读文件</option>
          <option value="standard" ${!a.permission || a.permission === 'standard' ? 'selected' : ''}>标准 · 改文件自由，执行命令要你点头</option>
          <option value="full" ${a.permission === 'full' ? 'selected' : ''}>放开 · 全放行，不再问</option>
        </select>
      </div>
      <div class="row"><textarea class="a-sys" placeholder="补充设定（可选）：这个成员的专长、脾气、限制">${esc(a.system || '')}</textarea></div>
    </div>`).join('') || '<div class="empty-hint">还没有成员，点下面的按钮添加。</div>'

  $$('#agentList [data-delagent]').forEach(b => {
    b.onclick = () => { state.draft.agents.splice(+b.dataset.delagent, 1); renderAgentList() }
  })
  $$('#agentList .a-prov').forEach(sel => {
    sel.onchange = () => {
      const it = sel.closest('.item')
      const p = state.draft.providers.find(x => x.id === sel.value)
      if (p && p.models?.length && !it.querySelector('.a-model').value) {
        it.querySelector('.a-model').value = p.models[0]
      }
    }
  })
}

$('#addProv').onclick = () => {
  state.draft.providers.push({ id: 'p-' + crypto.randomUUID().slice(0, 8), name: '新通道', baseUrl: '', apiKey: '', models: [] })
  renderProvList()
}
$('#addAgent').onclick = () => {
  const colors = ['#4aa8ff', '#ffb454', '#8b7bff', '#3ddc97', '#ff6b8b', '#38d0d0']
  state.draft.agents.push({
    id: 'a-' + crypto.randomUUID().slice(0, 8),
    name: '新成员',
    color: colors[state.draft.agents.length % colors.length],
    providerId: state.draft.providers[0]?.id || '',
    model: state.draft.providers[0]?.models?.[0] || '',
    system: ''
  })
  renderAgentList()
}
$('#pickWs').onclick = async () => {
  const p = await window.hub.pickFolder()
  if (p) $('#wsInput').value = p
}
$('#openWs').onclick = () => window.hub.openFolder($('#wsInput').value || state.rootWs)

// 新建工作区
$('#addWs').onclick = () => {
  $('#wsName').value = ''
  $('#wsDir').value = ''
  $('#modalWs').hidden = false
  setTimeout(() => $('#wsName').focus(), 40)
}
$('#pickWsDir').onclick = async () => {
  const p = await window.hub.pickFolder()
  if (p) $('#wsDir').value = p
}
$('#doCreateWs').onclick = async () => {
  const name = $('#wsName').value.trim()
  if (!name) { toast('给工作区起个名字'); return }
  const r = await window.hub.createWs({ name, dir: $('#wsDir').value.trim() })
  if (!r.ok) { toast('创建失败：' + r.error); return }
  $('#modalWs').hidden = true
  toast(`工作区「${name}」已创建`)
}
$('#wsName').addEventListener('keydown', e => { if (e.key === 'Enter') $('#doCreateWs').click() })

$('#saveSettings').onclick = async () => {
  const providers = $$('#provList .item').map(it => ({
    id: state.draft.providers[+it.dataset.i].id,
    name: it.querySelector('.p-name').value.trim(),
    baseUrl: it.querySelector('.p-url').value.trim(),
    apiKey: it.querySelector('.p-key').value.trim(),
    models: it.querySelector('.p-models').value.split(',').map(s => s.trim()).filter(Boolean),
    imageModel: it.querySelector('.p-image').value.trim(),
    enableSearch: it.querySelector('.p-search').checked
  }))
  const agents = $$('#agentList .item').map(it => ({
    id: state.draft.agents[+it.dataset.i].id,
    name: it.querySelector('.a-name').value.trim() || '成员',
    color: it.querySelector('.a-color').value,
    providerId: it.querySelector('.a-prov').value,
    model: it.querySelector('.a-model').value.trim(),
    permission: it.querySelector('.a-perm').value,
    system: it.querySelector('.a-sys').value.trim()
  }))
  const cfg = {
    ...state.cfg,
    providers,
    agents,
    workspace: $('#wsInput').value.trim(),
    maxSteps: Math.max(3, Math.min(40, Number($('#maxSteps').value) || 20)),
    temperature: Math.max(0, Math.min(2, Number($('#temperature').value) || 0.7)),
    computerUse: !!$('#computerUse')?.checked
  }
  const r = await window.hub.saveConfig(cfg)
  state.cfg = r.config
  applyState(r.state)
  const valid = new Set(state.roster.map(a => a.id))
  state.selected = new Set([...state.selected].filter(id => valid.has(id)))
  if (!state.selected.size && state.roster[0]) state.selected.add(state.roster[0].id)
  renderAll()
  $('#modalSettings').hidden = true
  toast('设置已保存')
}

init()