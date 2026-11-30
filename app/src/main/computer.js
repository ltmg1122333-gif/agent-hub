'use strict'
/**
 * 电脑操作能力：截屏 + 模拟鼠标键盘。
 *
 * 截图走 Electron 的 desktopCapturer（物理像素），鼠标键盘走 PowerShell 注入 user32。
 * 所有坐标对外都是「截图坐标」，这里负责换算成物理像素。
 */
const { execFileSync } = require('child_process')
const path = require('path')

const PS = path.join(
  process.env.SystemRoot || 'C:\\Windows',
  'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'
)

// 一次性把用到的 Win32 函数都声明好，一次调用里连续用
const WINAPI = `
Add-Type -MemberDefinition @'
[DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
[DllImport("user32.dll")] public static extern bool GetCursorPos(out CURPOS p);
[DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, int e);
[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
[DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
[DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowTextW(IntPtr h, System.Text.StringBuilder s, int n);
public struct CURPOS { public int X; public int Y; }
'@ -Name CA -Namespace CTL
Add-Type -AssemblyName System.Windows.Forms
`

function psRun(script) {
  // 统一 UTF-8 输出，避免中文窗口标题变乱码
  const wrapped = '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)\n' + script
  try {
    return execFileSync(PS, ['-NoProfile', '-NonInteractive', '-Command', wrapped], {
      windowsHide: true, encoding: 'utf8', timeout: 20000,
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim()
  } catch (err) {
    const msg = String(err?.stderr || err?.message || err).trim()
    throw new Error('模拟输入失败：' + msg.slice(0, 300))
  }
}

/** 截当前主屏，返回 JPEG base64 和尺寸信息 */
async function capture({ maxWidth = 1280, quality = 72 } = {}) {
  const { desktopCapturer, screen } = require('electron')
  const primary = screen.getPrimaryDisplay()
  const scale = primary.scaleFactor || 1
  const physicalW = Math.round(primary.size.width * scale)
  const physicalH = Math.round(primary.size.height * scale)

  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: physicalW, height: physicalH }
  })
  if (!sources.length) throw new Error('拿不到屏幕画面')

  const src = sources.find(s => String(s.display_id) === String(primary.id)) || sources[0]
  let img = src.thumbnail
  const shown = img.getSize()
  if (!shown.width) throw new Error('屏幕画面是空的')

  if (shown.width > maxWidth) {
    const h = Math.max(1, Math.round(shown.height * maxWidth / shown.width))
    img = img.resize({ width: maxWidth, height: h })
  }
  const out = img.getSize()
  const jpeg = img.toJPEG(quality)

  return {
    base64: jpeg.toString('base64'),
    mime: 'image/jpeg',
    width: out.width,          // 模型看到的坐标空间
    height: out.height,
    physicalWidth: physicalW,  // 真实像素
    physicalHeight: physicalH,
    scale: physicalW / out.width
  }
}

// ───────────────────────── 鼠标键盘

const BTN = { left: 0x0002, right: 0x0008, middle: 0x0020 }
const BTN_UP = { left: 0x0004, right: 0x0010, middle: 0x0040 }

function moveMouse(x, y) {
  psRun(`${WINAPI}[CTL.CA]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null`)
}

function click(x, y, button = 'left', double = false) {
  const down = BTN[button] ?? BTN.left
  const up = BTN_UP[button] ?? BTN_UP.left
  const times = double ? 2 : 1
  let script = `${WINAPI}[CTL.CA]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null\nStart-Sleep -Milliseconds 80\n`
  for (let i = 0; i < times; i++) {
    script += `[CTL.CA]::mouse_event(${down},0,0,0,0)\nStart-Sleep -Milliseconds 40\n[CTL.CA]::mouse_event(${up},0,0,0,0)\n`
    if (i === 0 && double) script += 'Start-Sleep -Milliseconds 60\n'
  }
  psRun(script)
}

function scroll(x, y, amount) {
  // amount > 0 向下滚
  const step = 120
  const notches = Math.max(1, Math.min(10, Math.abs(Math.round(amount))))
  const flag = amount > 0 ? 0x0800 : 0x0800
  let script = `${WINAPI}[CTL.CA]::SetCursorPos(${Math.round(x)}, ${Math.round(y)}) | Out-Null\nStart-Sleep -Milliseconds 60\n`
  for (let i = 0; i < notches; i++) {
    script += `[CTL.CA]::mouse_event(${flag},0,0,${amount > 0 ? -step : step},0)\n`
  }
  psRun(script)
}

function drag(x1, y1, x2, y2) {
  psRun(`${WINAPI}
[CTL.CA]::SetCursorPos(${Math.round(x1)}, ${Math.round(y1)}) | Out-Null
Start-Sleep -Milliseconds 120
[CTL.CA]::mouse_event(0x0002,0,0,0,0)
Start-Sleep -Milliseconds 120
[CTL.CA]::SetCursorPos(${Math.round(x2)}, ${Math.round(y2)}) | Out-Null
Start-Sleep -Milliseconds 160
[CTL.CA]::mouse_event(0x0004,0,0,0,0)
`)
}

/** 输入文字：中文走剪贴板 + Ctrl+V，英文数字走 SendKeys 更快 */
function typeText(text) {
  const s = String(text ?? '')
  if (!s) return
  const hasCJK = /[^\x00-\x7F]/.test(s)
  if (hasCJK) {
    const b64 = Buffer.from(s, 'utf16le').toString('base64')
    psRun(`${WINAPI}
$txt = [System.Text.Encoding]::Unicode.GetString([System.Convert]::FromBase64String('${b64}'))
Set-Clipboard -Value $txt
Start-Sleep -Milliseconds 120
[CTL.CA]::keybd_event(0x11,0,0,0)
[CTL.CA]::keybd_event(0x56,0,0,0)
Start-Sleep -Milliseconds 40
[CTL.CA]::keybd_event(0x56,0,2,0)
[CTL.CA]::keybd_event(0x11,0,2,0)
Start-Sleep -Milliseconds 120
`)
  } else {
    const escaped = s.replace(/[+^%~()[\]{}]/g, c => '{' + c + '}')
    psRun(`${WINAPI}[System.Windows.Forms.SendKeys]::SendWait('${escaped.replace(/'/g, "''")}')`)
  }
}

const VK = {
  enter: 0x0D, tab: 0x09, esc: 0x1B, escape: 0x1B, space: 0x20,
  backspace: 0x08, delete: 0x2E, up: 0x26, down: 0x28, left: 0x25, right: 0x27,
  home: 0x24, end: 0x23, pageup: 0x21, pagedown: 0x22,
  ctrl: 0x11, alt: 0x12, shift: 0x10, win: 0x5B,
  f1: 0x70, f2: 0x71, f3: 0x72, f4: 0x73, f5: 0x74, f6: 0x75,
  f7: 0x76, f8: 0x77, f9: 0x78, f10: 0x79, f11: 0x7A, f12: 0x7B
}

/** 组合键，例如 "ctrl+c" / "alt+tab" / "enter" */
function pressKey(combo) {
  const parts = String(combo || '').toLowerCase().split('+').map(p => p.trim()).filter(Boolean)
  if (!parts.length) throw new Error('没给按键')

  const codes = parts.map(p => {
    if (VK[p] !== undefined) return VK[p]
    if (/^[a-z]$/.test(p)) return p.toUpperCase().charCodeAt(0)
    if (/^[0-9]$/.test(p)) return p.charCodeAt(0)
    throw new Error(`不认识的键：${p}`)
  })

  let script = WINAPI
  for (const c of codes) script += `[CTL.CA]::keybd_event(${c},0,0,0)\nStart-Sleep -Milliseconds 30\n`
  for (const c of [...codes].reverse()) script += `[CTL.CA]::keybd_event(${c},0,2,0)\nStart-Sleep -Milliseconds 20\n`
  psRun(script)
}

/** 当前鼠标位置，用来对账 */
function pointerPosition() {
  const out = psRun(`${WINAPI}
$p = New-Object CTL.CA+CURPOS
[CTL.CA]::GetCursorPos([ref]$p) | Out-Null
"$($p.X),$($p.Y)"
`)
  const [x, y] = out.split(',').map(Number)
  return { x, y }
}

/** 当前前台窗口标题，给模型一点上下文 */
function activeWindow() {
  try {
    return psRun(`${WINAPI}
$buf = New-Object System.Text.StringBuilder 512
$h = [CTL.CA]::GetForegroundWindow()
[CTL.CA]::GetWindowTextW($h, $buf, 512) | Out-Null
$buf.ToString()
`)
  } catch { return '' }
}

module.exports = { capture, moveMouse, click, scroll, drag, typeText, pressKey, activeWindow, pointerPosition }