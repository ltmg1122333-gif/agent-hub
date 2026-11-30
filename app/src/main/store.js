'use strict'
const { app } = require('electron')
const fs = require('fs')
const path = require('path')

const DEFAULTS = {
  rosterName: 'Agent 群聊',
  providers: [
    {
      id: 'p-demo',
      name: '演示模式（不联网）',
      baseUrl: 'mock://demo',
      apiKey: '',
      models: ['demo']
    }
  ],
  agents: [
    { id: 'a-blue', name: '小蓝', color: '#4aa8ff', providerId: 'p-demo', model: 'demo', system: '', permission: 'full' },
    { id: 'a-orange', name: '小橙', color: '#ffb454', providerId: 'p-demo', model: 'demo', system: '', permission: 'full' }
  ],
  workspace: '',
  workspaces: [],
  activeWorkspace: '',
  maxSteps: 20,
  temperature: 0.7,
  computerUse: false
}

let cache = null

function configFile() {
  return path.join(app.getPath('userData'), 'config.json')
}

function load() {
  if (cache) return cache
  try {
    let raw = fs.readFileSync(configFile(), 'utf8')
    // 记事本 / PowerShell 存盘会带 BOM，JSON.parse 会直接失败，这里先剥掉
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1)
    cache = { ...structuredClone(DEFAULTS), ...JSON.parse(raw) }
  } catch {
    cache = structuredClone(DEFAULTS)
  }
  if (!Array.isArray(cache.providers)) cache.providers = []
  if (!Array.isArray(cache.agents)) cache.agents = []
  return cache
}

function save(patch) {
  const next = { ...load(), ...(patch || {}) }
  cache = next
  try {
    fs.mkdirSync(path.dirname(configFile()), { recursive: true })
    fs.writeFileSync(configFile(), JSON.stringify(next, null, 2), 'utf8')
  } catch (e) {
    console.error('[config] 保存失败', e)
  }
  return next
}

/**
 * 数据根目录。**绝对不能放在安装目录里** —— 卸载、升级、重装都会连带删掉。
 * 用户要求东西放 D 盘，所以优先用 D:\AgentHubData。
 */
function dataRoot() {
  try {
    if (fs.existsSync('D:\\')) return 'D:\\AgentHubData'
  } catch {}
  const base = app.getPath('documents') || app.getPath('userData')
  return path.join(base, 'AgentHubData')
}

function workspaceHome() {
  const dir = path.join(dataRoot(), 'workspace')
  try { fs.mkdirSync(dir, { recursive: true }) } catch {}
  return dir
}

function defaultWorkspace() {
  return path.join(workspaceHome(), '我的工作区')
}

function workspaceRoot() {
  if (process.env.AGENTHUB_WORKSPACE) {
    const dir = process.env.AGENTHUB_WORKSPACE
    try { fs.mkdirSync(dir, { recursive: true }) } catch {}
    return dir
  }
  const cfg = load()
  const dir = (cfg.workspace && cfg.workspace.trim()) || workspaceHome()
  try { fs.mkdirSync(dir, { recursive: true }) } catch {}
  return dir
}

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true })
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name)
    const d = path.join(dst, e.name)
    if (e.isDirectory()) copyDir(s, d)
    else if (e.isFile()) {
      if (!fs.existsSync(d)) fs.copyFileSync(s, d)
    }
  }
}

/**
 * 把落在安装目录里的工作区搬出来。
 * 早期版本默认在 <安装目录>\workspace，重装一次就全没了 —— 这里做一次自动迁移。
 */
function migrateOutOfInstallDir(cfg) {
  let exeDir = ''
  try { exeDir = path.dirname(app.getPath('exe')) } catch { return false }
  exeDir = exeDir.toLowerCase()

  const inside = (p) => {
    const s = String(p || '').toLowerCase()
    return s === exeDir || s.startsWith(exeDir + path.sep)
  }

  let changed = false

  for (const w of Array.isArray(cfg.workspaces) ? cfg.workspaces : []) {
    if (!w || !w.path || !inside(w.path)) continue
    const dest = path.join(workspaceHome(), path.basename(w.path))
    try {
      if (fs.existsSync(w.path) && !fs.existsSync(dest)) copyDir(w.path, dest)
      fs.mkdirSync(dest, { recursive: true })
      console.log('[migrate] 工作区迁出安装目录:', w.path, '->', dest)
      w.path = dest
      changed = true
    } catch (err) {
      console.error('[migrate] 失败', w.path, err)
    }
  }

  // 老的默认目录也要搬
  const legacy = path.join(exeDir, 'workspace')
  const legacyDest = workspaceHome()
  try {
    if (fs.existsSync(legacy) && fs.readdirSync(legacy).length) {
      copyDir(legacy, legacyDest)
      changed = true
    }
  } catch {}

  if (cfg.workspace && inside(cfg.workspace)) {
    cfg.workspace = ''
    changed = true
  }

  return changed
}

module.exports = { DEFAULTS, load, save, configFile, workspaceRoot, workspaceHome, dataRoot, defaultWorkspace, migrateOutOfInstallDir }