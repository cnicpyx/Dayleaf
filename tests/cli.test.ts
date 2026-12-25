import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest'

let root: string
let cli: string
let home: string

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'dayleaf-cli-'))
  cli = join(root, 'dayleaf.cjs')
  await build({
    entryPoints: ['src/node/cli.ts'],
    bundle: true,
    platform: 'node',
    target: 'node22',
    format: 'cjs',
    outfile: cli,
  })
})
beforeEach(async () => {
  home = await mkdtemp(join(root, 'home-'))
})
afterAll(async () => {
  if (root) await rm(root, { recursive: true, force: true })
})

async function run(args: string[], input = '', fail = false) {
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      process.execPath,
      [cli, ...args],
      {
        timeout: 10_000,
        encoding: 'utf8',
        env: { ...process.env, DAYLEAF_HOME: home, CODEX_HOME: join(home, 'codex') },
      },
      (error, stdout, stderr) => {
        if (!!error !== fail || (fail ? stdout : stderr)) {
          reject(Error(`Unexpected exit ${error?.code ?? 0} ${stderr}`))
        } else resolve(fail ? stderr : stdout)
      },
    )
    child.stdin!.end(input)
  })
}

async function json(args: string[], input?: string) {
  return JSON.parse(await run(args, input))
}

it('keeps tasks, widget and CLI aligned and detects a stale edit', async () => {
  const item = await json(['add', '核对插图', '--due', '2030-02-28', '--star'])
  const edited = await json(['edit', item.id, '--title', '确认插图', '--note', '第三页', '--unstar'])
  expect(edited).toMatchObject({ title: '确认插图', note: '第三页', starred: false })
  expect(await run(['delete', item.id, '--if-updated-at', item.updatedAt], '', true)).toContain('已更新')
  expect((await json(['done', item.id])).doneAt).toBeTruthy()
  expect(await json(['list'])).toEqual([])
  expect(await json(['list', '--done'])).toHaveLength(1)
  expect((await json(['undo', item.id])).doneAt).toBeNull()
  const widget = JSON.parse(await readFile(join(home, 'widget.json'), 'utf8'))
  expect(widget.tasks[0]).toMatchObject({ id: item.id, title: '确认插图' })
  await json(['delete', item.id])
  expect(await json(['list', '--all'])).toEqual([])
}, 20_000)

it('advances a recurring task exactly once given its revision', async () => {
  const item = await json(['add', '回顾', '--due', '2099-01-31', '--repeat', 'monthly'])
  const args = ['done', item.id, '--if-updated-at', item.updatedAt]
  const result = await json(args)
  expect(result.due).toBe('2099-02-28')
  expect(result.completedId).toBeTruthy()
  await run(args, '', true)
  expect((await json(['list', '--done']))[0].id).toBe(result.completedId)
  await run(['add', '无效', '--repeat', 'daily'], '', true)
  await run(['edit', item.id, '--due', '2099-02-29'], '', true)
  expect((await json(['edit', item.id, '--due', 'none'])).repeat).toBe('none')
}, 20_000)

it('imports and exports markdown by page, including stdin and files', async () => {
  const page = await json(['page-add', '工作'])
  expect(await json(['pages'])).toHaveLength(2)
  const text = '# 计划\n- [ ] 带上纸笔\n- [x] 定会议室\n'
  const initial = await json(['markdown', '--page', '工作', '--stdin'], text)
  expect(await run(['markdown', '--page', page.id, '--raw'])).toBe(text)
  expect(await json(['list', '--page', page.id])).toHaveLength(1)
  expect(await json(['list', '--page', 'inbox'])).toHaveLength(0)
  const file = join(home, 'notes.md')
  await writeFile(file, '# 计划\n- [ ] 交流')
  await json(['markdown', '--page', page.id, '--file', file, '--if-match', initial.revision])
  await run(['markdown', '--page', page.id, '--stdin', '--if-match', initial.revision], text, true)
  expect((await json(['list']))[0].title).toBe('交流')
}, 20_000)

it('does not echo secrets and clears credentials when the target changes', async () => {
  const secret = 'test-secret-unique'
  const config = await run(
    [
      'config',
      '--url',
      'https://example.test/dav/',
      '--username',
      'private-user',
      '--password-stdin',
      '--folder',
      './图像/',
      '--share-quota',
      'true',
    ],
    secret + '\r\n',
  )
  expect(config).not.toContain(secret)
  expect(config).not.toContain('private-user')
  expect(JSON.parse(config)).toMatchObject({ hasPassword: true, folder: '图像', shareQuota: true })
  expect(await run(['config', '--password=' + secret], '', true)).not.toContain(secret)
  expect(await run(['config', '--url', 'https://user:' + secret + '@example.test'], '', true)).not.toContain(
    secret,
  )
  expect(await json(['config', '--url', 'https://other.test/'])).toMatchObject({
    hasUsername: false,
    hasPassword: false,
  })
  expect((await json(['--home', join(home, 'separate'), 'config'])).url).toBe('')
  expect(await json(['quota'])).toBeNull()
}, 20_000)

it('syncs via a local WebDAV directory and keeps preferences private', async () => {
  let manifest = ''
  const server = createServer(async (req, res) => {
    if (
      req.url !== '/dir/dayleaf-v1.json' ||
      req.headers.authorization !== 'Basic ' + Buffer.from('user:secret').toString('base64')
    ) {
      res.writeHead(403).end()
    } else if (req.method === 'GET') {
      res.writeHead(manifest ? 200 : 404, { ETag: '"1"' }).end(manifest)
    } else if (req.method === 'PUT' && req.headers['if-none-match'] === '*' && !manifest) {
      req.setEncoding('utf8')
      for await (const part of req) manifest += part
      res.writeHead(201).end()
    } else res.writeHead(412).end()
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    const addr = server.address()
    if (!addr || typeof addr === 'string') throw Error('No test server address')
    const config = [
      'config',
      '--url',
      `http://127.0.0.1:${addr.port}/dir`,
      '--username',
      'user',
      '--password-stdin',
    ]
    await mkdir(join(home, 'codex'))
    await json(config, 'secret\n')
    const item = await json(['add', '从甲同步到乙'])
    expect(await json(['sync'])).toEqual({ pages: 1, tasks: 1, assets: 0 })
    expect(manifest).not.toContain('secret')
    const second = ['--home', join(home, 'second')]
    await json([...second, ...config], 'secret\n')
    await json([...second, 'sync'])
    expect((await json([...second, 'list']))[0].id).toBe(item.id)
  } finally {
    server.close()
  }
}, 20_000)
