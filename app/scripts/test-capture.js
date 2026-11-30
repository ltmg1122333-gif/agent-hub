// 用 Electron 跑一次截屏，验证 desktopCapturer 在 v45 里是否可用
const { app } = require('electron')
const fs = require('fs')
const path = require('path')

app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  try {
    const computer = require('../src/main/computer')
    const shot = await computer.capture({ maxWidth: 900, quality: 70 })
    console.log('截图尺寸:', shot.width, 'x', shot.height)
    console.log('物理尺寸:', shot.physicalWidth, 'x', shot.physicalHeight)
    console.log('缩放比  :', shot.scale.toFixed(3))
    console.log('base64  :', Math.round(shot.base64.length / 1024), 'KB')

    const out = path.join(__dirname, '..', 'shots', 'capture-test.jpg')
    fs.mkdirSync(path.dirname(out), { recursive: true })
    fs.writeFileSync(out, Buffer.from(shot.base64, 'base64'))
    console.log('已保存:', out)

    console.log('前台窗口:', computer.activeWindow())
  } catch (err) {
    console.error('失败:', err.message)
  } finally {
    app.quit()
  }
})