// Generate the native application icons from the same paths as the in-app mark.
const { app, BrowserWindow } = require('electron')
const { readFileSync, mkdirSync, writeFileSync } = require('node:fs')
app.disableHardwareAcceleration()
app.whenReady().then(async () => {
  const mark = readFileSync('public/leaf.svg', 'utf8')
  const html =
    '<style>body{margin:0}svg{position:absolute;width:68%;left:16%;top:16%}div{position:absolute;inset:5%;border-radius:24%;background:linear-gradient(#fafdf5,#e2efe4);box-shadow:0 1.5vw 3vw #15322226,inset 0 0 0 .5vw #ccdccc}</style><div>' +
    mark +
    '</div>'
  const win = new BrowserWindow({ show: false, width: 1024, height: 1024, transparent: true, frame: false })
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html))
  const source = await win.webContents.capturePage()
  const png = (size) => source.resize({ width: size, height: size, quality: 'best' }).toPNG()
  const blocks = []
  for (const [i, code] of ['icp4', 'icp5', 'icp6', 'ic07', 'ic08', 'ic09', 'ic10'].entries()) {
    const data = png(16 << i)
    const block = Buffer.alloc(8)
    block.write(code)
    block.writeUInt32BE(data.length + 8, 4)
    blocks.push(block, data)
  }
  const icns = Buffer.concat([Buffer.from('icns0000'), ...blocks])
  icns.writeUInt32BE(icns.length, 4)
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const dir = Buffer.alloc(6 + 16 * sizes.length)
  dir.writeUInt16LE(1, 2)
  dir.writeUInt16LE(sizes.length, 4)
  const ico = [dir]
  let offset = dir.length
  sizes.forEach((size, i) => {
    const img = png(size)
    const pos = 6 + 16 * i
    dir[pos] = dir[pos + 1] = size % 256
    dir.writeUInt16LE(1, pos + 4)
    dir.writeUInt16LE(32, pos + 6)
    dir.writeUInt32LE(img.length, pos + 8)
    dir.writeUInt32LE(offset, pos + 12)
    ico.push(img)
    offset += img.length
  })
  mkdirSync('build', { recursive: true })
  writeFileSync('build/icon.icns', icns)
  writeFileSync('build/icon.ico', Buffer.concat(ico))
  app.quit()
})
