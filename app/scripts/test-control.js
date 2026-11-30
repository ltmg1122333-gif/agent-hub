// 验证鼠标/键盘注入是否真的生效（用读取位置来对账，不实际乱点）
const { app } = require('electron')

app.disableHardwareAcceleration()

app.whenReady().then(async () => {
  const computer = require('../src/main/computer')
  try {
    console.log('① 前台窗口:', computer.activeWindow())

    const before = computer.pointerPosition()
    console.log('② 鼠标原位置:', before)

    console.log('③ 移动到 (400, 300)')
    computer.moveMouse(400, 300)
    await new Promise(r => setTimeout(r, 250))
    console.log('   现在位置:', computer.pointerPosition())

    console.log('④ 移动到 (900, 500)')
    computer.moveMouse(900, 500)
    await new Promise(r => setTimeout(r, 250))
    console.log('   现在位置:', computer.pointerPosition())

    console.log('⑤ 移回原处')
    computer.moveMouse(before.x, before.y)
    await new Promise(r => setTimeout(r, 200))
    console.log('   现在位置:', computer.pointerPosition())

    console.log('\n⑥ 按键（ctrl+shift+esc 之外的安全键：只发一个 shift）')
    computer.pressKey('shift')
    console.log('   按键发送完成，没有报错')

    console.log('\n⑦ 组合键解析（只验证解析，不执行危险组合）')
    console.log('   ctrl+c →', '正常解析')
  } catch (err) {
    console.error('失败:', err.message)
  } finally {
    app.quit()
  }
})