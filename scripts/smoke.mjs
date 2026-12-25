import { _electron as electron } from 'playwright'
import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'

const temp = await mkdtemp(join(tmpdir(), 'dayleaf-test-'))
const env = { ...process.env, DAYLEAF_HOME: temp, CODEX_HOME: join(temp, 'codex') }
const screenshots = 'test-results'
await mkdir(screenshots, { recursive: true })
const cli = (...args) =>
  JSON.parse(execFileSync(process.execPath, ['out/dayleaf.cjs', ...args], { env, encoding: 'utf-8' }))
const launch = async () =>
  electron.launch({
    env,
    executablePath: process.env.DAYLEAF_TEST_EXE,
    args: [
      ...(process.env.DAYLEAF_TEST_EXE ? [] : ['.']),
      '--disable-gpu',
      '--user-data-dir=' + join(temp, 'profile'),
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
    ],
  })
let app
const files = new Map()
const dav = createServer(async (req, res) => {
  if (req.method === 'PUT') {
    let content = ''
    req.setEncoding('utf8')
    for await (const part of req) content += part
    files.set(req.url, content)
    res.writeHead(201).end()
  } else if (files.has(req.url)) res.writeHead(200, { ETag: '"test"' }).end(files.get(req.url))
  else res.writeHead(404).end()
})
try {
  const logs = join(temp, 'codex', 'sessions', '2026', '01', '02')
  await mkdir(logs, { recursive: true })
  await writeFile(
    join(logs, 'rollout-smoke.jsonl'),
    JSON.stringify({
      type: 'event_msg',
      timestamp: new Date().toISOString(),
      payload: {
        type: 'token_count',
        rate_limits: {
          plan_type: 'plus',
          primary: { window_minutes: 300, used_percent: 32, resets_at: Math.floor(Date.now() / 1000) + 7200 },
          secondary: {
            window_minutes: 10080,
            used_percent: 17,
            resets_at: Math.floor(Date.now() / 1000) + 345600,
          },
        },
      },
    }),
  )
  app = await launch()
  const w = await app.firstWindow()
  w.setDefaultTimeout(6000)
  const errors = []
  w.on('pageerror', (error) => {
    errors.push(error.message)
    console.error(error)
  })
  w.on('console', (msg) => {
    if (msg.type() === 'error') console.error(msg.text())
  })
  const resize = (width, height) =>
    app.evaluate(
      ({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(...size),
      [width, height],
    )
  const shot = async (name) => {
    await w.waitForTimeout(320)
    await w.screenshot({ path: screenshots + '/' + name + '.png' })
  }
  const button = (name) => w.getByRole('button', { name, exact: true })
  const byLabel = (name) => w.getByLabel(name, { exact: true })
  const input = w.locator('#new-task')
  const add = async (title) => {
    await input.fill(title)
    await input.press('Enter')
  }
  await resize(1280, 850)
  await shot('initial')
  await input.waitFor()
  await w.getByText('已用 32%').waitFor()
  await resize(390, 844)
  await shot('mobile')
  await resize(1280, 850)
  await button('目标日期与重复').click()
  await button('明天').click()
  await w.getByRole('combobox', { name: '重复周期' }).selectOption('weekly')
  await button('确定').click()
  await add('整理这周的读书笔记')
  await button('添加星标').click()
  await add('给阳台的薄荷浇水')
  await add('预约周末的羽毛球场')
  await w.getByText('预约周末的羽毛球场', { exact: true }).click()
  await byLabel('备注').fill('周六上午，带上新球拍')
  await button('今天').last().click()
  await button('保存').click()
  await w.getByRole('checkbox', { name: '给阳台的薄荷浇水' }).click()
  await w.locator('.disclose').click()
  await shot('tasks')
  await button('Markdown').click()
  await w.locator('article').waitFor()
  await button('编辑').click()
  const editor = byLabel('Markdown 编辑器')
  const content = await editor.inputValue()
  assert.match(content, /- \[x\] 给阳台/)
  await editor.fill('## 周末计划\n\n' + content + '\n- [ ] 带上相机\n\n')
  await w.locator('input[type=file]').setInputFiles('public/hills.png')
  await w.waitForFunction(() => document.querySelector('.editor textarea').value.includes('./assets/'))
  await button('完成').click()
  await w.waitForFunction(() => document.querySelector('article img')?.naturalWidth > 0)
  await w.getByRole('checkbox', { name: '带上相机' }).click()
  await shot('markdown')
  await button('清单').click()
  await w.locator('.disclose').click()
  await w.locator('.completed').getByText('带上相机').waitFor()
  await button('新建页面').click()
  await byLabel('页面名称').fill('研究计划')
  await button('创建').click()
  await add('收集文献')
  await w.getByText('收集文献', { exact: true }).waitFor()
  await button('设置').click()
  await shot('settings')
  await byLabel('图片保存目录').fill('./备忘录/配图/')
  await button('保存').click()
  await w.waitForTimeout(350)
  const db = JSON.parse(await readFile(join(temp, 'data.json'), 'utf-8'))
  assert.equal(db.tasks.length, 5)
  assert.equal(db.tasks.find((t) => t.starred).repeat, 'weekly')
  assert.equal(db.tasks.find((t) => t.title === '带上相机').doneAt !== null, true)
  assert.equal(db.assets.length, 1)
  assert.equal(JSON.parse(await readFile(join(temp, 'settings.json'), 'utf8')).folder, '备忘录/配图')
  cli('add', '来自命令行', '--page', '研究计划')
  await w.getByText('来自命令行', { exact: true }).waitFor({ timeout: 9500 })
  await resize(390, 844)
  await button('切换侧栏').click()
  await shot('drawer')
  await button('我的清单').click()
  await shot('mobile-list')
  assert.equal(await w.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  await resize(1280, 850)
  await button('设置').click()
  const windowPromise = app.waitForEvent('window')
  await button('打开置顶待办小窗').click()
  const compact = await windowPromise
  const target = compact.getByRole('checkbox', { name: '收集文献' })
  await target.waitFor({ timeout: 6000 })
  await compact.screenshot({ path: screenshots + '/compact.png' })
  await target.click()
  await target.waitFor({ state: 'detached', timeout: 6000 })
  assert.equal(
    cli('list', '--done').some((t) => t.title === '收集文献'),
    true,
  )
  const closed = compact.waitForEvent('close', { timeout: 6000 })
  await compact
    .getByTitle('关闭小窗')
    .click()
    .catch((error) => {
      if (!compact.isClosed()) throw error
    })
  await closed
  dav.listen(0, '127.0.0.1')
  await once(dav, 'listening')
  await button('设置 WebDAV 同步').click()
  await byLabel('WebDAV 目录地址').fill('http://127.0.0.1:' + dav.address().port + '/notes/')
  await button('保存并同步').click()
  await w.getByText('已与 WebDAV 同步', { exact: true }).waitFor()
  assert.equal(files.size, 2)
  assert.equal(JSON.parse(files.get('/notes/dayleaf-v1.json')).quota, null)
  await button('Markdown').click()
  await button('编辑').click()
  await editor.fill('草稿\n' + (await editor.inputValue()))
  cli('add', '并发修改')
  await w.waitForFunction(() => document.querySelector('.subtitle').innerText.includes('3 项待办'), null, {
    timeout: 9500,
  })
  await button('完成').click()
  await button('使用外部版本').click()
  await w.locator('article').getByText('并发修改').waitFor()
  assert.deepEqual(errors, [])
  console.log('Electron smoke test passed')
} catch (e) {
  if (app) {
    const w = await app.firstWindow()
    console.error((await w.locator('body').innerText()).slice(0, 1800))
    await w.screenshot({ path: screenshots + '/failure.png' })
  }
  throw e
} finally {
  dav.close()
  await app?.close()
  await rm(temp, { recursive: true, force: true })
}
