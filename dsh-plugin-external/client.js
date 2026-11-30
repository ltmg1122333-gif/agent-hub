window.__ModuleLoader__.load({
  id: '@local/dsh-external-ai',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useCallback, useSyncExternalStore } = React

    const BASE = 'http://127.0.0.1:47823'

    // ───────────────────────────── 共享状态（按钮和浮窗各在一个 slot 里）

    let open = false
    const listeners = new Set()
    const emit = () => listeners.forEach(fn => fn())

    const store = {
      isOpen: () => open,
      setOpen(v) { open = v; emit() },
      toggle() { open = !open; emit() },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) }
    }

    const useOpen = () => useSyncExternalStore(store.subscribe, store.isOpen, store.isOpen)

    // ───────────────────────────── 样式

    const css = `
.dsxai-btn {
  display: inline-flex; align-items: center; gap: 5px;
  height: 26px; padding: 0 9px; border: none; border-radius: 7px;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-size: 12px; font-family: inherit; cursor: pointer; white-space: nowrap;
}
.dsxai-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsxai-btn[data-on="true"] { background: var(--dsw-alias-interactive-bg-active); color: var(--dsw-alias-label-primary); }
.dsxai-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-state-business-primary); }

.dsxai-panel {
  position: fixed; right: 24px; top: 112px;
  width: clamp(330px, 22vw, 460px);
  height: min(540px, calc(100vh - 260px));
  display: flex; flex-direction: column;
  background: var(--dsw-alias-bg-layer-2);
  border: 1px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  box-shadow: 0 12px 40px var(--dsw-alias-bg-mask-1);
  overflow: hidden;
  font-size: 13px;
  color: var(--dsw-alias-label-primary);
  z-index: 200;
}
.dsxai-head {
  display: flex; align-items: center; gap: 8px;
  padding: 9px 12px; border-bottom: 1px solid var(--dsw-alias-border-l2);
  flex: none; cursor: move; user-select: none;
}
.dsxai-title { font-size: 12.5px; font-weight: 600; }
.dsxai-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dsxai-x {
  width: 22px; height: 22px; border: none; border-radius: 6px;
  background: transparent; color: var(--dsw-alias-label-tertiary);
  font-size: 15px; line-height: 1; cursor: pointer; flex: none;
}
.dsxai-x:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsxai-back {
  width: 24px; height: 24px; border: none; border-radius: 6px; cursor: pointer; flex: none;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-size: 14px; line-height: 1; padding: 0;
}
.dsxai-back:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }

.dsxai-resize {
  position: absolute; right: 0; bottom: 0; width: 16px; height: 16px;
  cursor: nwse-resize; z-index: 3;
}
.dsxai-resize::after {
  content: ''; position: absolute; right: 3px; bottom: 3px; width: 7px; height: 7px;
  border-right: 2px solid var(--dsw-alias-border-l3);
  border-bottom: 2px solid var(--dsw-alias-border-l3);
}
.dsxai-resize:hover::after { border-color: var(--dsw-alias-state-business-primary); }

.dsxai-body { flex: 1; min-height: 0; overflow-y: auto; padding: 10px 12px; display: flex; flex-direction: column; gap: 9px; }
.dsxai-empty { margin: auto; text-align: center; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 1.7; padding: 16px; }

.dsxai-msg { display: flex; flex-direction: column; gap: 3px; }
.dsxai-who { font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.dsxai-text {
  padding: 8px 10px; border-radius: 9px; line-height: 1.65; font-size: 12.5px;
  background: var(--dsw-alias-bg-layer-3); white-space: pre-wrap; word-break: break-word;
}
.dsxai-msg[data-me="1"] .dsxai-text { background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary-inverted); }
.dsxai-msg img { max-width: 100%; border-radius: 8px; display: block; }
.dsxai-badge {
  margin-left: 6px; padding: 0 4px; border-radius: 4px; font-size: 9.5px;
  border: 1px solid var(--dsw-alias-border-l3); color: var(--dsw-alias-label-tertiary);
}
.dsxai-msg[data-from="main"] .dsxai-text {
  background: transparent;
  border: 1px dashed var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-primary);
}
.dsxai-err { color: var(--dsw-alias-state-error-primary); font-size: 12px; }

.dsxai-pending {
  margin: 0 12px 8px; padding: 9px 10px; border-radius: 9px;
  border: 1px dashed var(--dsw-alias-state-warn-primary);
  background: var(--dsw-alias-bg-layer-3);
  display: flex; flex-direction: column; gap: 7px; flex: none;
}
.dsxai-pending .dsxai-ttl { font-size: 11px; color: var(--dsw-alias-state-warn-label); }
.dsxai-row { display: flex; gap: 6px; align-items: center; }

.dsxai-foot { flex: none; border-top: 1px solid var(--dsw-alias-border-l2); padding: 8px 10px 10px; display: flex; flex-direction: column; gap: 7px; }
.dsxai-select {
  width: 100%; height: 28px; padding: 0 8px; border-radius: 7px; font-size: 12px; font-family: inherit;
  background: var(--dsw-alias-bg-layer-3); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); outline: none;
}
.dsxai-input {
  width: 100%; min-height: 56px; max-height: 140px; resize: vertical; padding: 8px 9px;
  border-radius: 8px; font-size: 12.5px; font-family: inherit; line-height: 1.6;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); outline: none;
}
.dsxai-input:focus { border-color: var(--dsw-alias-state-business-primary); }
.dsxai-send {
  height: 30px; padding: 0 14px; border: none; border-radius: 8px; cursor: pointer;
  background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-inverted);
  font-size: 12.5px; font-family: inherit; font-weight: 500;
}
.dsxai-send:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.dsxai-send:disabled { opacity: .5; cursor: not-allowed; }
.dsxai-ghost {
  height: 26px; padding: 0 10px; border-radius: 7px; cursor: pointer; font-size: 12px; font-family: inherit;
  background: transparent; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l2);
}
.dsxai-ghost:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsxai-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }

.dsxai-cfg { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px 12px; overflow-y: auto; }
.dsxai-field { display: flex; flex-direction: column; gap: 4px; }
.dsxai-field label { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dsxai-field input {
  height: 28px; padding: 0 8px; border-radius: 7px; font-size: 12px; font-family: inherit;
  background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary);
  border: 1px solid var(--dsw-alias-border-l2); outline: none;
}
.dsxai-field input:focus { border-color: var(--dsw-alias-state-business-primary); }
.dsxai-card { border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; padding: 9px 10px; display: flex; flex-direction: column; gap: 6px; }
.dsxai-card-h { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 600; }
`

    function StyleOnce() {
      return h('style', { 'data-dsxai': '1', dangerouslySetInnerHTML: { __html: css } })
    }

    // ───────────────────────────── 接口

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

    // ───────────────────────────── 输入框上的开关

    function SidecarButton() {
      const isOpen = useOpen()
      return h(React.Fragment, null,
        h(StyleOnce),
        h('button', {
          type: 'button',
          className: 'dsxai-btn',
          'data-on': isOpen ? 'true' : 'false',
          title: isOpen ? '收起协作小窗' : '打开协作小窗，把任务交给千问等外部模型',
          onClick: () => store.toggle()
        }, h('span', { className: 'dsxai-dot' }), '协作')
      )
    }

    // ───────────────────────────── 浮窗

    function SidecarPanel() {
      const isOpen = useOpen()
      const [state, setState] = useState({ models: [], involvement: 'high', enabled: true })
      const [modelId, setModelId] = useState('')
      const [draft, setDraft] = useState('')
      const [msgs, setMsgs] = useState([])
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')
      const [pending, setPending] = useState(null)
      const [transcript, setTranscript] = useState([])
      const [showCfg, setShowCfg] = useState(false)
      const bodyRef = useRef(null)
      const panelRef = useRef(null)

      // 位置和大小：拖动 / 拉角都记住
      const POS_KEY = 'dsh-external-ai-window'
      const [box, setBox] = useState(() => {
        try { return JSON.parse(localStorage.getItem(POS_KEY)) } catch { return null }
      })
      const [drag, setDrag] = useState(null)

      useEffect(() => {
        try { if (box) localStorage.setItem(POS_KEY, JSON.stringify(box)) } catch {}
      }, [box])

      // 窗口变小了别把小窗留在屏幕外
      useEffect(() => {
        const onWin = () => setBox(b => {
          if (!b) return b
          return {
            ...b,
            x: Math.min(b.x, Math.max(4, window.innerWidth - 160)),
            y: Math.min(b.y, Math.max(4, window.innerHeight - 80)),
            w: Math.min(b.w, Math.max(300, window.innerWidth - 20)),
            h: Math.min(b.h, Math.max(240, window.innerHeight - 20))
          }
        })
        window.addEventListener('resize', onWin)
        return () => window.removeEventListener('resize', onWin)
      }, [])

      useEffect(() => {
        if (!drag) return
        const onMove = (e) => {
          const dx = e.clientX - drag.x0
          const dy = e.clientY - drag.y0
          if (drag.mode === 'move') {
            setBox(b => {
              const base = b || { w: drag.w, h: drag.h }
              return {
                ...base,
                x: Math.max(4, Math.min(window.innerWidth - 160, drag.l0 + dx)),
                y: Math.max(4, Math.min(window.innerHeight - 80, drag.t0 + dy))
              }
            })
          } else {
            setBox(b => {
              const base = b || { x: drag.l0, y: drag.t0 }
              return {
                ...base,
                w: Math.max(300, Math.min(window.innerWidth - 40, drag.w + dx)),
                h: Math.max(240, Math.min(window.innerHeight - 60, drag.h + dy))
              }
            })
          }
        }
        const onUp = () => setDrag(null)
        window.addEventListener('mousemove', onMove)
        window.addEventListener('mouseup', onUp)
        document.body.style.userSelect = 'none'
        return () => {
          window.removeEventListener('mousemove', onMove)
          window.removeEventListener('mouseup', onUp)
          document.body.style.userSelect = ''
        }
      }, [drag])

      const startDrag = (mode) => (e) => {
        if (e.target.closest('button, input, textarea, select')) return
        const rect = panelRef.current?.getBoundingClientRect()
        if (!rect) return
        e.preventDefault()
        setDrag({ mode, x0: e.clientX, y0: e.clientY, l0: rect.left, t0: rect.top, w: rect.width, h: rect.height })
      }

      const boxStyle = box
        ? { left: box.x, top: box.y, width: box.w, height: box.h, right: 'auto', bottom: 'auto' }
        : null

      const resetBox = () => {
        setBox(null)
        try { localStorage.removeItem(POS_KEY) } catch {}
      }

      // 拉配置
      useEffect(() => {
        if (!isOpen) return
        let alive = true
        api('/state').then(s => {
          if (!alive) return
          setState(s)
          if (!modelId && s.models.length) setModelId(s.models[0].id)
        }).catch(e => { if (alive) setErr('连不上协作服务：' + e.message) })
        return () => { alive = false }
      }, [isOpen])

      // 告诉 Host：小窗开没开（关着时主对话不许往外转）
      useEffect(() => {
        api('/open-state', { open: isOpen }).catch(() => {})
      }, [isOpen])

      // 轮询：待放行的任务 + 主对话转过来的往来记录
      useEffect(() => {
        if (!isOpen) return
        let stop = false
        const tick = async () => {
          try {
            const [p, t] = await Promise.all([api('/pending'), api('/transcript')])
            if (stop) return
            setPending(p.item || null)
            setTranscript(t.list || [])
          } catch {}
        }
        tick()
        const timer = setInterval(tick, 1500)
        return () => { stop = true; clearInterval(timer) }
      }, [isOpen])

      useEffect(() => {
        if (bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight
      }, [msgs, transcript])

      const model = state.models.find(m => m.id === modelId) || state.models[0]

      // 主对话的往来 + 自己在这里聊的，合成一条时间线
      const STATUS_TEXT = {
        pending: '等待放行…',
        waiting: '等你点发送',
        running: '正在处理…',
        done: '',
        rejected: '你拒绝了这次',
        error: ''
      }
      const timeline = [
        ...transcript.flatMap(r => {
          const items = [{
            key: r.id + '-q', role: 'user', from: 'main',
            name: '主对话 → ' + (r.modelName || '协作'),
            text: r.prompt, at: r.at
          }]
          if (r.status === 'done') {
            items.push({
              key: r.id + '-a', role: 'model', name: r.modelName || '协作',
              text: r.text || '', image: r.image, at: r.at + 1
            })
          } else if (r.status === 'error') {
            items.push({ key: r.id + '-a', role: 'model', name: r.modelName || '协作', text: '（失败）' + (r.error || ''), at: r.at + 1 })
          } else {
            items.push({ key: r.id + '-a', role: 'model', name: r.modelName || '协作', text: STATUS_TEXT[r.status] || r.status, at: r.at + 1 })
          }
          return items
        }),
        ...msgs.map((m, i) => ({
          ...m,
          key: 'local-' + i,
          name: m.role === 'user' ? '你' : (model ? model.name : '协作'),
          at: m.at || 0
        }))
      ].sort((a, b) => (a.at || 0) - (b.at || 0))

      const send = useCallback(async () => {
        const prompt = String(draft || '').trim()
        if (!prompt || !model || busy) return
        setErr('')
        setBusy(true)
        setDraft('')
        setMsgs(m => [...m, { role: 'user', text: prompt, at: Date.now() }])
        try {
          const isImage = /画|图片|插图|封面|生成图|image/i.test(prompt) && (model.imageModel || model.kind === 'image')
          const r = isImage
            ? await api('/image', { modelId: model.id, prompt })
            : await api('/chat', { modelId: model.id, prompt, history: msgs.filter(x => !x.image).slice(-8) })
          setMsgs(m => [...m, r.image
            ? { role: 'model', text: '（图片）', image: r.image, at: Date.now() }
            : { role: 'model', text: r.text, at: Date.now() }])
        } catch (e) {
          setErr(e.message)
          setMsgs(m => [...m, { role: 'model', text: '（失败）' + e.message, at: Date.now() }])
        } finally {
          setBusy(false)
        }
      }, [draft, model, busy, msgs])

      const approve = useCallback(async (allow) => {
        const item = pending
        setPending(null)
        try {
          await api('/approve', { id: item.id, allow })
          if (allow) setMsgs(m => [...m, { role: 'user', text: item.prompt }, { role: 'model', text: '已放行，正在处理…' }])
        } catch (e) { setErr(e.message) }
      }, [pending])

      if (!isOpen) return null

      const chatHeader = h('div', {
        className: 'dsxai-head',
        onMouseDown: startDrag('move'),
        onDoubleClick: resetBox,
        title: '按住拖动，双击还原大小'
      },
        h('span', { className: 'dsxai-title' }, '协作模型'),
        h('span', { className: 'dsxai-sub' }, state.involvement === 'low' ? '低参与 · 自动发送' : '高参与 · 先确认'),
        h('button', { className: 'dsxai-x', title: '模型管理', style: { marginLeft: 'auto' }, onClick: () => setShowCfg(true) }, '⚙'),
        h('button', { className: 'dsxai-x', title: '收起', onClick: () => store.setOpen(false) }, '×')
      )

      const cfgHeader = h('div', { className: 'dsxai-head', onMouseDown: startDrag('move') },
        h('button', { className: 'dsxai-back', title: '回到对话', onClick: () => setShowCfg(false) }, '←'),
        h('span', { className: 'dsxai-title' }, '协作设置'),
        h('button', { className: 'dsxai-x', title: '收起小窗', style: { marginLeft: 'auto' }, onClick: () => store.setOpen(false) }, '×')
      )

      const resizeHandle = h('div', {
        className: 'dsxai-resize',
        title: '拖动改变大小',
        onMouseDown: (e) => {
          const rect = panelRef.current?.getBoundingClientRect()
          if (!rect) return
          e.preventDefault()
          e.stopPropagation()
          setDrag({ mode: 'size', x0: e.clientX, y0: e.clientY, l0: rect.left, t0: rect.top, w: rect.width, h: rect.height })
        }
      })

      if (showCfg) {
        return h(React.Fragment, null, h(StyleOnce),
          h('div', { className: 'dsxai-panel', ref: panelRef, style: boxStyle },
            cfgHeader,
            h(ConfigPane, { state, onReload: s => setState(s), onDone: () => setShowCfg(false) }),
            resizeHandle
          ))
      }

      return h(React.Fragment, null,
        h(StyleOnce),
        h('div', { className: 'dsxai-panel', ref: panelRef, style: boxStyle },
          chatHeader,
          h('div', { className: 'dsxai-body', ref: bodyRef },
            !state.models.length
              ? h('div', { className: 'dsxai-empty' },
                  '还没有配置协作模型。', h('br'),
                  '点右上角 ⚙ 添加一个（Base URL + API Key + 模型名）。')
              : timeline.length === 0
                ? h('div', { className: 'dsxai-empty' },
                    `在这里直接和「${model ? model.name : '协作'}」对话。`, h('br'),
                    '主对话要转任务过来时，也会显示在这里。')
                : timeline.map(item => h('div', {
                    key: item.key,
                    className: 'dsxai-msg',
                    'data-me': item.role === 'user' ? '1' : '0',
                    'data-from': item.from === 'main' ? 'main' : 'local'
                  },
                  h('span', { className: 'dsxai-who' },
                    item.name || (item.role === 'user' ? '你' : (model ? model.name : '协作')),
                    item.from === 'main' ? h('span', { className: 'dsxai-badge' }, '主对话') : null),
                  item.image
                    ? h('img', { src: item.image, alt: '' })
                    : h('div', { className: 'dsxai-text' }, item.text)
                )),
            err ? h('div', { className: 'dsxai-err' }, err) : null
          ),

          pending ? h('div', { className: 'dsxai-pending' },
            h('div', { className: 'dsxai-ttl' }, `主对话想把这个任务转给「${pending.modelName || '协作'}」`),
            h('div', { className: 'dsxai-text' }, pending.prompt),
            h('div', { className: 'dsxai-row' },
              h('button', { className: 'dsxai-send', onClick: () => approve(true) }, '发送'),
              h('button', { className: 'dsxai-ghost', onClick: () => approve(false) }, '不用了')
            )
          ) : null,

          h('div', { className: 'dsxai-foot' },
            state.models.length > 1
              ? h('select', {
                  className: 'dsxai-select', value: modelId,
                  onChange: e => setModelId(e.target.value)
                }, state.models.map(m => h('option', { key: m.id, value: m.id }, m.name + (m.imageModel ? ' · 可绘图' : ''))))
              : null,
            h('textarea', {
              className: 'dsxai-input',
              placeholder: '把任务交给它，例如：画一张赞美生命的封面图',
              value: draft,
              onChange: e => setDraft(e.target.value),
              onKeyDown: e => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send() }
              }
            }),
            h('div', { className: 'dsxai-row' },
              h('button', { className: 'dsxai-send', disabled: busy || !draft.trim(), onClick: () => send() },
                busy ? '等待回复…' : '发送'),
              h('span', { className: 'dsxai-hint' }, 'Ctrl+Enter 发送')
            )
          ),
          resizeHandle
        )
      )
    }

    // ───────────────────────────── 模型管理

    function ConfigPane({ state, onReload, onDone }) {
      const [draft, setDraft] = useState({ name: '', baseUrl: '', apiKey: '', model: '', imageModel: '' })
      const [busy, setBusy] = useState(false)
      const [err, setErr] = useState('')

      const reload = async () => {
        const s = await api('/state')
        onReload(s)
      }

      const add = async () => {
        if (!draft.name.trim() || !draft.baseUrl.trim() || !draft.model.trim()) {
          setErr('名称、Base URL、模型名都要填')
          return
        }
        setBusy(true); setErr('')
        try {
          await api('/models/add', { model: { ...draft, id: 'm' + Date.now().toString(36) } })
          setDraft({ name: '', baseUrl: '', apiKey: '', model: '', imageModel: '' })
          await reload()
        } catch (e) { setErr(e.message) } finally { setBusy(false) }
      }

      const remove = async (id) => {
        if (!confirm('删掉这个模型？')) return
        try { await api('/models/remove', { id }); await reload() } catch (e) { setErr(e.message) }
      }

      const setInvolvement = async (v) => {
        try { await api('/config', { involvement: v }); await reload() } catch (e) { setErr(e.message) }
      }

      return h('div', { className: 'dsxai-cfg' },
        h('div', { className: 'dsxai-card' },
          h('div', { className: 'dsxai-card-h' }, '用户参与强度'),
          h('div', { className: 'dsxai-hint' }, '低：主对话要把任务转出去时直接发，不打扰你'),
          h('div', { className: 'dsxai-row' },
            h('button', {
              className: 'dsxai-ghost',
              style: state.involvement === 'low' ? { borderColor: 'var(--dsw-alias-state-business-primary)' } : null,
              onClick: () => setInvolvement('low')
            }, '低 · 自动发送'),
            h('button', {
              className: 'dsxai-ghost',
              style: state.involvement === 'high' ? { borderColor: 'var(--dsw-alias-state-business-primary)' } : null,
              onClick: () => setInvolvement('high')
            }, '高 · 先问我')
          )
        ),

        state.models.map(m => h('div', { key: m.id, className: 'dsxai-card' },
          h('div', { className: 'dsxai-card-h' },
            m.name,
            h('button', {
              className: 'dsxai-x', title: '删除', style: { marginLeft: 'auto' },
              onClick: () => remove(m.id)
            }, '×')
          ),
          h('div', { className: 'dsxai-hint' }, m.model + ' · ' + m.baseUrl),
          m.imageModel ? h('div', { className: 'dsxai-hint' }, '绘图：' + m.imageModel) : null
        )),

        h('div', { className: 'dsxai-card' },
          h('div', { className: 'dsxai-card-h' }, '添加模型'),
          h('div', { className: 'dsxai-field' }, h('label', null, '名字'),
            h('input', { value: draft.name, placeholder: '千问', onChange: e => setDraft({ ...draft, name: e.target.value }) })),
          h('div', { className: 'dsxai-field' }, h('label', null, 'Base URL'),
            h('input', { value: draft.baseUrl, placeholder: 'https://…/compatible-mode/v1', onChange: e => setDraft({ ...draft, baseUrl: e.target.value }) })),
          h('div', { className: 'dsxai-field' }, h('label', null, 'API Key'),
            h('input', { type: 'password', value: draft.apiKey, placeholder: 'sk-…', onChange: e => setDraft({ ...draft, apiKey: e.target.value }) })),
          h('div', { className: 'dsxai-field' }, h('label', null, '对话模型名'),
            h('input', { value: draft.model, placeholder: 'qwen-plus', onChange: e => setDraft({ ...draft, model: e.target.value }) })),
          h('div', { className: 'dsxai-field' }, h('label', null, '绘图模型名（可留空）'),
            h('input', { value: draft.imageModel, placeholder: 'qwen-image-3.0', onChange: e => setDraft({ ...draft, imageModel: e.target.value }) })),
          err ? h('div', { className: 'dsxai-err' }, err) : null,
          h('button', { className: 'dsxai-send', disabled: busy, onClick: add }, busy ? '保存中…' : '添加')
        ),

        h('button', {
          className: 'dsxai-ghost',
          style: { marginTop: '2px', height: '32px' },
          onClick: onDone
        }, '完成，回到对话')
      )
    }

    // ───────────────────────────── 注册

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('conversation.input.right', () => ctx.slots.register({
          name: 'conversation.input.right',
          id: 'external-ai-toggle',
          order: 40
        }, SidecarButton))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'external-ai-panel',
          order: 40
        }, SidecarPanel))
      }
    }
  }
})