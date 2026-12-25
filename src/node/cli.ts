#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { z } from 'zod'
import { applyMarkdown, renderMarkdown } from '../core/markdown'
import {
  add,
  byDate,
  cleanFolder,
  createPage,
  edit,
  livePages,
  liveTasks,
  progress,
  repeats,
  toggle,
  type DB,
  type Page,
  type Patch,
  type Repeat,
  type Settings,
  type Task,
} from '../core/model'
import { checkUrl } from '../core/sync'
import { readQuota } from './quota'
import { NativeStore } from './store'

const help = `页间 Dayleaf · 本地清单

dayleaf [--home 目录] <命令> [选项]
  list [--page 页面] [--all | --done] [--star] [--due 日期]
  add "标题" [--page 页面] [--due 日期] [--repeat 周期] [--note 备注] [--star]
  edit ID [--title 标题] [--page 页面] [--due 日期|none] [--repeat 周期]
          [--note 备注] [--star | --unstar]
  done ID | undo ID | delete ID
  pages | page-add "页面名"
  markdown [--page 页面] [--raw | --stdin | --file 文件] [--if-match 版本]
  config [--url WebDAV目录] [--username 账号] [--password-stdin] [--folder 图片目录]
         [--share-quota true|false] [--show-quota true|false] [--auto-sync true|false]
  sync | quota | help

日期为 YYYY-MM-DD。周期可选 ${Object.keys(repeats).join('、')}。
页面可填 ID 或唯一名称。list 默认列出所有页面的未完成事项。新增事项和 Markdown 默认使用 inbox。
markdown 默认读取。--stdin 或 --file 将替换整页，原文中省略的待办会被删除。
edit、done、undo、delete 支持 --if-updated-at 指定任务的 updatedAt，防止覆盖新修改。
WebDAV 密码通过管道输入。--home 优先于 DAYLEAF_HOME，默认目录为 ~/.dayleaf。
`

const string = { type: 'string' } as const
const flag = { type: 'boolean' } as const
const options = {
  help: { ...flag, short: 'h' },
  home: string,
  page: string,
  all: flag,
  done: flag,
  title: string,
  due: string,
  repeat: string,
  note: string,
  star: flag,
  unstar: flag,
  'if-updated-at': string,
  raw: flag,
  stdin: flag,
  file: string,
  'if-match': string,
  url: string,
  username: string,
  'password-stdin': flag,
  folder: string,
  'share-quota': string,
  'show-quota': string,
  'auto-sync': string,
}

function parse() {
  try {
    return parseArgs({ options, allowPositionals: true, tokens: true })
  } catch {
    // Parser diagnostics can contain a supplied secret (e.g. --password=...).
    throw Error('选项无效或缺少参数，请运行 dayleaf help。密码仅支持 --password-stdin')
  }
}

function page(db: DB, value = 'inbox') {
  const pages = livePages(db)
  const exact = pages.find((p) => p.id === value)
  if (exact) return exact
  const matches = pages.filter((p) => p.name === value)
  if (matches.length !== 1) throw Error('页面不存在或重名，请用 pages 获取页面 ID')
  return matches[0]
}

function task(db: DB, id: string, expected?: string) {
  const t = liveTasks(db).find((t) => t.id === id)
  if (!t) throw Error('任务不存在')
  if (expected !== undefined && expected !== t.updatedAt) throw Error('任务已更新，请重新读取')
  return t
}

function summary({ id, name, updatedAt }: Page) {
  return { id, name, updatedAt }
}

function describe(t: Task) {
  return { ...t, progress: progress(t) }
}

function markdown(db: DB, p: Page) {
  const text = renderMarkdown(db, p)
  return { ...summary(p), text, revision: createHash('sha256').update(text).digest('hex') }
}

async function stdin(limit: number) {
  if (process.stdin.isTTY) throw Error('请通过管道或重定向提供输入')
  process.stdin.setEncoding('utf8')
  let text = ''
  for await (const chunk of process.stdin) {
    text += chunk
    if (text.length > limit) throw Error('输入太长')
  }
  return text
}

function bool(value: string) {
  if (value === 'true' || value === 'false') return value === 'true'
  throw Error('开关参数请使用 true 或 false')
}

function publicSettings(s: Settings) {
  return {
    url: s.url ? checkUrl(s.url) : '',
    hasUsername: !!s.username,
    hasPassword: !!s.password,
    folder: s.folder,
    showQuota: s.showQuota,
    shareQuota: s.shareQuota,
    autoSync: s.autoSync,
  }
}

async function main() {
  const { values: v, positionals, tokens } = parse()
  const [cmd = 'help', arg] = positionals
  if (cmd === 'help' || v.help) return process.stdout.write(help)
  if (v.home !== undefined && !v.home.trim()) throw Error('数据目录不能为空')
  const store = new NativeStore(v.home)
  const used = tokens.filter((t) => t.kind === 'option').map((t) => t.name)
  function check(count: number, ...allowed: string[]) {
    if (
      positionals.length !== count + 1 ||
      new Set(used).size !== used.length ||
      used.some((k) => k !== 'home' && !allowed.includes(k))
    ) {
      throw Error('命令参数有误，请运行 dayleaf help')
    }
  }

  function due() {
    if (v.due === 'none') return null
    if (!z.iso.date().safeParse(v.due).success) throw Error('日期请使用 YYYY-MM-DD 或 none')
    return v.due!
  }

  function changes(db: DB): Patch {
    const patch: Patch = {}
    if (v.title !== undefined) patch.title = v.title
    if (v.page !== undefined) patch.pageId = page(db, v.page).id
    if (v.note !== undefined) patch.note = v.note
    if (v.due !== undefined) patch.due = due()
    if (v.repeat !== undefined) {
      if (!Object.hasOwn(repeats, v.repeat)) throw Error('未知的重复周期')
      patch.repeat = v.repeat as Repeat
    }
    if (v.star && v.unstar) throw Error('请只指定 --star 或 --unstar')
    if (v.star || v.unstar) patch.starred = !!v.star
    return patch
  }

  const print = (data: unknown) => process.stdout.write(JSON.stringify(data) + '\n')
  switch (cmd) {
    case 'list': {
      check(0, 'page', 'all', 'done', 'star', 'due')
      if (v.done && v.all) throw Error('请只指定 --done 或 --all')
      const { db } = await store.read()
      const pageId = v.page === undefined ? undefined : page(db, v.page).id
      const date = v.due === undefined ? undefined : due()
      return print(
        liveTasks(db)
          .filter(
            (t) =>
              (!pageId || t.pageId === pageId) &&
              (v.all || !!t.doneAt === !!v.done) &&
              (!v.star || t.starred) &&
              (date === undefined || t.due === date),
          )
          .sort((a, b) => Number(b.starred) - Number(a.starred) || byDate(a, b))
          .map(describe),
      )
    }
    case 'add': {
      check(1, 'page', 'due', 'repeat', 'note', 'star')
      let item!: Task
      await store.update((db) => {
        item = add(db, arg, changes(db))
      })
      return print(describe(item))
    }
    case 'edit':
    case 'done':
    case 'undo':
    case 'delete': {
      check(
        1,
        'if-updated-at',
        ...(cmd === 'edit' ? ['title', 'page', 'due', 'repeat', 'note', 'star', 'unstar'] : []),
      )
      let item!: Task
      let completedId: string | undefined
      await store.update((db) => {
        item = task(db, arg, v['if-updated-at'])
        if (cmd === 'edit') {
          const patch = changes(db)
          if (!Object.keys(patch).length) throw Error('请指定要修改的字段')
          edit(item, patch)
        } else if (cmd === 'delete') {
          edit(item, { deleted: true })
        } else if ((cmd === 'done') !== !!item.doneAt) {
          const count = db.tasks.length
          toggle(db, item)
          if (db.tasks.length > count) completedId = db.tasks[count].id
        }
      })
      return print({ ...describe(item), completedId })
    }
    case 'pages': {
      check(0)
      return print(livePages((await store.read()).db).map(summary))
    }
    case 'page-add': {
      check(1)
      let created!: Page
      await store.update((db) => {
        created = createPage(db, arg)
      })
      return print(summary(created))
    }
    case 'markdown': {
      check(0, 'page', 'raw', 'stdin', 'file', 'if-match')
      if (v.stdin && v.file !== undefined) throw Error('请选择一个输入来源')
      if (!v.stdin && v.file === undefined) {
        if (v['if-match'] !== undefined) throw Error('--if-match 仅用于写入')
        const { db } = await store.read()
        const document = markdown(db, page(db, v.page))
        return v.raw ? process.stdout.write(document.text) : print(document)
      }
      if (v.raw) throw Error('--raw 仅用于读取')
      const source = v.file !== undefined ? await readFile(v.file, 'utf8') : await stdin(3_000_000)
      const updated = await store.update((db) => {
        const p = page(db, v.page)
        if (v['if-match'] !== undefined && v['if-match'] !== markdown(db, p).revision) {
          throw Error('页面已变化，请重新读取')
        }
        applyMarkdown(db, p, source)
      })
      return print(markdown(updated, page(updated, v.page)))
    }
    case 'config': {
      check(0, 'url', 'username', 'password-stdin', 'folder', 'share-quota', 'show-quota', 'auto-sync')
      const { settings: s } = await store.read()
      if (v.url !== undefined) {
        const url = v.url.trim() ? checkUrl(v.url.trim()) : ''
        if (!url || !s.url || url !== checkUrl(s.url)) {
          s.username = ''
          s.password = ''
        }
        s.url = url
      }
      if (v.username !== undefined && v.username !== s.username) {
        s.username = v.username
        s.password = ''
      }
      if (v['password-stdin']) s.password = (await stdin(16384)).replace(/\r?\n$/, '')
      if (v.folder !== undefined) s.folder = cleanFolder(v.folder)
      if (v['share-quota'] !== undefined) s.shareQuota = bool(v['share-quota'])
      if (v['show-quota'] !== undefined) s.showQuota = bool(v['show-quota'])
      if (v['auto-sync'] !== undefined) s.autoSync = bool(v['auto-sync'])
      if (used.some((k) => k !== 'home')) await store.configure(s)
      return print(publicSettings(s))
    }
    case 'quota': {
      check(0)
      return print(await readQuota())
    }
    case 'sync': {
      check(0)
      const db = await store.sync()
      return print({ pages: livePages(db).length, tasks: liveTasks(db).length, assets: db.assets.length })
    }
    default:
      throw Error('未知命令，请运行 dayleaf help')
  }
}

main().catch((error) => {
  const message =
    error instanceof z.ZodError
      ? error.issues[0].message
      : error instanceof Error
        ? error.message
        : '操作失败'
  process.stderr.write(JSON.stringify({ error: message }) + '\n')
  process.exitCode = 1
})
