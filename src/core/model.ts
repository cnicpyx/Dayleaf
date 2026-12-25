import { z } from 'zod'

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/)
const date = z.iso.date().refine((v) => v >= '1000-01-01')
const stamp = z.iso.datetime()
const common = { id, updatedAt: stamp, deleted: z.boolean() }
export const repeats = {
  none: '不重复',
  daily: '每天',
  weekdays: '每个工作日',
  weekly: '每周',
  monthly: '每月',
  yearly: '每年',
}
const taskSchema = z
  .object({
    ...common,
    pageId: id,
    title: z
      .string()
      .trim()
      .min(1)
      .max(4096)
      .regex(/^[^\r\n]+$/),
    note: z.string().max(200000),
    starred: z.boolean(),
    start: stamp,
    due: date.nullable(),
    repeat: z.enum(repeatsKeys()),
    anchor: date.nullable(),
    doneAt: stamp.nullable(),
    createdAt: stamp,
  })
  .refine((t) => t.repeat === 'none' || (t.due && t.anchor), '重复任务需要目标日期')
function repeatsKeys() {
  return Object.keys(repeats) as (keyof typeof repeats)[]
}

const pageSchema = z.object({
  ...common,
  name: z.string().trim().min(1).max(120),
  text: z.string().max(3_000_000),
  slots: z.array(id),
})
const folder = z
  .string()
  .min(1)
  .max(160)
  .refine(
    (p) =>
      p
        .split('/')
        .every(
          (part) =>
            /^[\p{L}\p{N}_ -][\p{L}\p{N}_. -]*$/u.test(part) &&
            !/[ .]$/.test(part) &&
            !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part),
        ),
    '请使用相对目录，例如 ./assets/',
  )
export const assetPath = z.string().refine((s) => {
  const split = s.lastIndexOf('/')
  return (
    split > 0 &&
    folder.safeParse(s.slice(0, split)).success &&
    /^[\da-f-]{36}\.(png|jpg|jpeg|gif|webp|avif)$/.test(s.slice(split + 1))
  )
}, '图片路径无效')
export function cleanFolder(p: string) {
  return folder.parse(
    p
      .trim()
      .replaceAll('\\', '/')
      .replace(/^\.\/|\/+$/g, ''),
  )
}
const quota = z.object({
  plan: z.string().nullable(),
  capturedAt: stamp,
  windows: z
    .array(
      z.object({
        name: z.string(),
        usedPercent: z.number().min(0).max(100),
        windowMinutes: z.number().nullable(),
        resetsAt: stamp.nullable(),
      }),
    )
    .max(8),
  credits: z.string().optional(),
})
export const dbSchema = z
  .object({
    version: z.literal(1),
    pages: z.array(pageSchema).min(1),
    tasks: z.array(taskSchema),
    assets: z.array(assetPath),
    quota: quota.nullable(),
  })
  .refine((db) => {
    const pageIds = new Set(db.pages.map((p) => p.id))
    return (
      pageIds.has('inbox') &&
      !db.pages.find((p) => p.id === 'inbox')?.deleted &&
      pageIds.size === db.pages.length &&
      db.tasks.every((t) => pageIds.has(t.pageId)) &&
      new Set(db.tasks.map((t) => t.id)).size === db.tasks.length
    )
  }, '清单文件结构无效')
export type DB = z.infer<typeof dbSchema>
export type Task = z.infer<typeof taskSchema>
export type Page = z.infer<typeof pageSchema>
export type Repeat = Task['repeat']
export type Patch = Partial<
  Pick<Task, 'title' | 'pageId' | 'due' | 'note' | 'repeat' | 'starred' | 'deleted'>
>
export const settingsSchema = z.object({
  url: z.string().default(''),
  username: z.string().default(''),
  password: z.string().default(''),
  folder: folder.default('assets'),
  showQuota: z.boolean().default(true),
  shareQuota: z.boolean().default(false),
  autoSync: z.boolean().default(false),
})
export type Settings = z.infer<typeof settingsSchema>
export const nowISO = () => new Date().toISOString()
export function tick(previous: string) {
  return new Date(Math.max(Date.now(), Date.parse(previous) + 1)).toISOString()
}
export function fresh(): DB {
  return {
    version: 1,
    pages: [
      {
        id: 'inbox',
        name: '我的清单',
        text: '',
        slots: [],
        deleted: false,
        updatedAt: new Date(0).toISOString(),
      },
    ],
    tasks: [],
    assets: [],
    quota: null,
  }
}
export const dayKey = (d = new Date()) =>
  [
    String(d.getFullYear()).padStart(4, '0'),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
export const localDate = (s: string) => new Date(s + 'T12:00:00')
export function shift(key: string, days: number) {
  const d = localDate(key)
  d.setDate(d.getDate() + days)
  return dayKey(d)
}
export function nextDue(t: Task, today = dayKey()) {
  if (!t.due || !t.anchor || t.repeat === 'none') throw Error('请为循环选择目标日期')
  const start = localDate(t.anchor),
    current = localDate(t.due)
  const after = t.due > today ? t.due : today
  if (t.repeat === 'daily') return shift(after, 1)
  if (t.repeat === 'weekdays') {
    let next = shift(after, 1)
    while ([0, 6].includes(localDate(next).getDay())) next = shift(next, 1)
    return next
  }
  if (t.repeat === 'weekly') {
    const n = (current.getDay() - localDate(after).getDay() + 7) % 7 || 7
    return shift(after, n)
  }
  // Keep the original day across February, short months and leap years.
  const d = localDate(after)
  const occurrence = (year: number, month: number) => {
    const lastDay = new Date(year, month + 1, 0).getDate()
    return dayKey(new Date(year, month, Math.min(start.getDate(), lastDay)))
  }
  const y = d.getFullYear(),
    m = d.getMonth()
  if (t.repeat === 'yearly') {
    const candidate = occurrence(y, start.getMonth())
    return candidate > after ? candidate : occurrence(y + 1, start.getMonth())
  }
  const candidate = occurrence(y, m)
  return candidate > after ? candidate : occurrence(y, m + 1)
}
export function progress(t: Task, at = Date.now()) {
  if (!t.due) return null
  if (t.doneAt) return 100
  const start = Date.parse(t.start),
    end = Date.parse(t.due + 'T23:59:59.999')
  if (at >= end || start >= end) return 100
  return Math.max(0, Math.floor(((at - start) / (end - start)) * 100))
}
export function createPage(db: DB, name: string) {
  const p = pageSchema.parse({
    name,
    id: crypto.randomUUID(),
    text: '',
    slots: [],
    updatedAt: nowISO(),
    deleted: false,
  })
  db.pages.push(p)
  return p
}
export function livePages(db: DB) {
  return db.pages.filter((p) => !p.deleted)
}
export function liveTasks(db: DB) {
  const pages = new Set(livePages(db).map((p) => p.id))
  return db.tasks.filter((t) => !t.deleted && pages.has(t.pageId))
}
export function add(db: DB, title: string, patch: Patch = {}) {
  const now = nowISO()
  const t = taskSchema.parse({
    id: crypto.randomUUID(),
    title,
    note: '',
    due: null,
    starred: false,
    repeat: 'none',
    pageId: 'inbox',
    createdAt: now,
    start: now,
    updatedAt: now,
    doneAt: null,
    deleted: false,
    ...patch,
    anchor: patch.due || null,
  })
  if (!livePages(db).some((p) => p.id === t.pageId)) throw Error('页面不存在')
  db.tasks.push(t)
  return t
}
export function edit(t: Task, patch: Patch) {
  const fields: Partial<Task> = { ...patch }
  if (patch.due !== undefined && patch.due !== t.due) {
    fields.anchor = patch.due
    fields.start = nowISO()
    if (!patch.due && patch.repeat === undefined) fields.repeat = 'none'
  }
  if (patch.repeat && patch.repeat !== t.repeat) fields.anchor = fields.due ?? t.due
  Object.assign(t, taskSchema.parse({ ...t, ...fields, updatedAt: tick(t.updatedAt) }))
}
export function toggle(db: DB, t: Task, at = nowISO()) {
  const updatedAt = tick(t.updatedAt)
  if (!t.doneAt && t.repeat !== 'none') {
    const due = nextDue(t, dayKey(new Date(at)))
    // Two offline devices can finish the same occurrence before either syncs.
    const occurrence = t.id + '_' + Date.parse(t.start)
    const historyId =
      occurrence.length <= 80 && !db.tasks.some((row) => row.id === occurrence)
        ? occurrence
        : crypto.randomUUID()
    db.tasks.push({ ...t, id: historyId, doneAt: at, updatedAt, repeat: 'none', starred: false })
    Object.assign(t, { due, start: at, updatedAt })
  } else Object.assign(t, { doneAt: t.doneAt ? null : at, updatedAt })
  return t
}
export function widget(db: DB) {
  const pending = liveTasks(db).filter((t) => !t.doneAt)
  pending.sort((a, b) => Number(b.starred) - Number(a.starred) || byDate(a, b))
  return JSON.stringify({
    updatedAt: nowISO(),
    total: pending.length,
    tasks: pending.slice(0, 12).map(({ id, title, due, starred }) => ({ id, title, due, starred })),
  })
}
export function byDate(a: Task, b: Task) {
  return (a.due || 'z').localeCompare(b.due || 'z') || a.createdAt.localeCompare(b.createdAt)
}

// Per-record last write wins. A fixed tiebreaker makes independent merges converge.
function union<T extends { id: string; updatedAt: string }>(left: T[], right: T[]): T[] {
  const map = new Map(left.map((t) => [t.id, t]))
  for (const t of right) {
    const was = map.get(t.id)
    if (
      !was ||
      was.updatedAt < t.updatedAt ||
      (was.updatedAt === t.updatedAt && JSON.stringify(was) < JSON.stringify(t))
    )
      map.set(t.id, t)
  }
  return [...map.values()].sort((a, b) => (a.id < b.id ? -1 : 1))
}
export function merge(a: DB, b: DB): DB {
  const newest = [a.quota, b.quota].sort((x, y) => {
    const time = (y?.capturedAt || '').localeCompare(x?.capturedAt || '')
    return time || (JSON.stringify(x) < JSON.stringify(y) ? 1 : -1)
  })[0]
  return {
    version: 1,
    pages: union(a.pages, b.pages),
    tasks: union(a.tasks, b.tasks),
    assets: [...new Set([...a.assets, ...b.assets])].sort(),
    quota: newest,
  }
}
