'use strict'
const { app, BrowserWindow, ipcMain, Menu, shell, dialog } = require('electron')
const path = require('path')
const fs = require('fs')

app.setName('AgentHub')

const store = require('./store')
const { Runtime } = require('./runtime')

let win = null
let rt = null

function broadcast(evt) {
  if (win && !win.isDestroyed()) win.webContents.send('hub:event', evt)
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 1020,
    minHeight: 640,
    show: false,
    backgroundColor: '#0d1117',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0e1319', symbolColor: '#8b96a8', height: 50 },
    title: 'Agent Hub — 多 Agent 群聊协作平台',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  Menu.setApplicationMenu(null)
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'))
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
}

app.whenReady().then(() => {
  app.setAppUserModelId('com.agenthub.app')
  rt = new Runtime(broadcast)

  const cfg = store.load()
  // 老版本把工作区放在了安装目录里，重装就全丢了 —— 启动时先搬出来
  if (store.migrateOutOfInstallDir(cfg)) {
    store.save({ workspaces: cfg.workspaces, workspace: cfg.workspace })
  }
  rt.configure(cfg)

  createWindow()
  registerIpc()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

// 退出前把没落盘的对话写掉
app.on('before-quit', () => {
  try { rt && rt.flush() } catch (err) { console.error('[quit] flush 失败', err) }
})

function registerIpc() {
  ipcMain.handle('hub:init', () => ({
    config: store.load(),
    state: rt.getState(),
    logs: rt.logs.slice(-500)
  }))

  ipcMain.handle('hub:saveConfig', (_e, cfg) => {
    const next = store.save(cfg)
    rt.configure(next)
    return { config: next, state: rt.getState() }
  })

  ipcMain.handle('hub:testProvider', async (_e, p) => {
    try {
      const r = await require('./llm').test({
        baseUrl: p.baseUrl, apiKey: p.apiKey, model: p.model || (p.models && p.models[0])
      })
      return { ok: true, ...r }
    } catch (err) {
      return { ok: false, error: err?.message || String(err) }
    }
  })

  ipcMain.handle('hub:send', async (_e, payload) => {
    rt.send(payload)
    return true
  })

  ipcMain.handle('hub:interrupt', (_e, { agentId, text }) => {
    rt.interrupt(agentId, text)
    return true
  })

  ipcMain.handle('hub:resolve', (_e, { agentId, action, text }) => {
    rt.resolve(agentId, { action, text })
    return true
  })

  ipcMain.handle('hub:answer', (_e, { agentId, value }) => {
    rt.answer(agentId, value)
    return true
  })

  ipcMain.handle('hub:stop', (_e, { agentId }) => {
    rt.stop(agentId)
    return true
  })

  ipcMain.handle('hub:reset', () => {
    rt.reset()
    return true
  })

  ipcMain.handle('hub:switchWs', (_e, { id }) => {
    try { return { ok: rt.switchWorkspace(id), state: rt.getState() } }
    catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:createWs', (_e, { name, dir }) => {
    try {
      const ws = rt.createWorkspace(name, dir)
      return { ok: true, workspace: ws, state: rt.getState() }
    } catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:removeWs', (_e, { id }) => {
    try { return { ok: rt.removeWorkspace(id), state: rt.getState() } }
    catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:confirm', (_e, { agentId, allow }) => {
    rt.confirmAnswer(agentId, allow)
    return true
  })

  // 快速开关：只改这一个字段，不重建成员列表
  ipcMain.handle('hub:toggleComputer', (_e, on) => {
    const val = !!on
    store.save({ computerUse: val })
    if (rt.cfg) rt.cfg.computerUse = val
    return { ok: true, computerUse: val }
  })

  ipcMain.handle('hub:snapList', () => {
    try { return { ok: true, list: rt.listSnaps(), state: rt.snap ? { kind: rt.snap.kind, reason: rt.snap.reason } : null } }
    catch (err) { return { ok: false, error: err.message, list: [] } }
  })

  ipcMain.handle('hub:snapCommit', (_e, { label }) => {
    try { return { ok: true, id: rt.commitSnap(label), list: rt.listSnaps() } }
    catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:snapRestore', (_e, { sha }) => {
    try { rt.restoreSnap(sha); return { ok: true, list: rt.listSnaps() } }
    catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:snapshot', (_e, { label }) => {
    try { return { ok: true, snapshot: rt.snapshot(label) } }
    catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:restore', (_e, { id }) => {
    try { return { ok: true, snapshot: rt.restore(id) } }
    catch (err) { return { ok: false, error: err.message } }
  })

  ipcMain.handle('hub:readImage', (_e, { name }) => {
    try {
      const root = rt.workspace
      if (!root) return { ok: false, error: '没有工作区' }

      const file = path.resolve(root, String(name || ''))
      const rel = path.relative(root, file)
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { ok: false, error: '路径越界' }
      if (!fs.existsSync(file)) return { ok: false, error: '文件不存在' }

      const stat = fs.statSync(file)
      if (stat.size > 8 * 1024 * 1024) return { ok: false, error: '图片超过 8MB' }

      const ext = path.extname(file).toLowerCase()
      const mime = {
        '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
        '.webp': 'image/webp', '.gif': 'image/gif'
      }[ext]
      if (!mime) return { ok: false, error: '不是图片格式' }

      const b64 = fs.readFileSync(file).toString('base64')
      return { ok: true, url: `data:${mime};base64,${b64}` }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })

  ipcMain.handle('hub:theme', (_e, theme) => {
    if (win && !win.isDestroyed()) {
      try {
        win.setTitleBarOverlay(theme === 'light'
          ? { color: '#eef3fa', symbolColor: '#58657a', height: 50 }
          : { color: '#0e1319', symbolColor: '#8b96a8', height: 50 })
      } catch {}
    }
    return true
  })

  ipcMain.handle('hub:pickFolder', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择工作区目录',
      properties: ['openDirectory', 'createDirectory']
    })
    if (r.canceled || !r.filePaths[0]) return null
    return r.filePaths[0]
  })

  ipcMain.handle('hub:openFolder', async (_e, p) => {
    const target = p || rt.workspace
    await shell.openPath(target)
    return true
  })
}