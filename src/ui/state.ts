import { useSyncExternalStore } from 'react'
import { dbSchema, fresh, merge, settingsSchema, type DB, type Settings } from '../core/model'
import * as host from './bridge'

type Notice = { message: string; action?: () => void; label?: string }
let state = {
  db: fresh(),
  settings: settingsSchema.parse({}),
  ready: false,
  failed: false,
  saving: false,
  syncing: false,
  quota: null as DB['quota'],
  notice: null as Notice | null,
  lastSync: localStorage.getItem('lastSync'),
}
const listeners = new Set<() => void>()
function update(patch: Partial<typeof state>) {
  state = { ...state, ...patch }
  listeners.forEach((fn) => fn())
}
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export const useStore = () => useSyncExternalStore(subscribe, () => state)
let timer: ReturnType<typeof setTimeout>
export function notify(message: string, action?: () => void, label = '撤销') {
  clearTimeout(timer)
  update({ notice: { message, action, label } })
  timer = setTimeout(() => update({ notice: null }), 5000)
}
export function error(e: unknown) {
  let message = String((e as Error)?.message || e).replace(/^Error invoking remote method .*?Error: /, '')
  if (message.startsWith('[')) message = '请检查日期、任务名称和保存路径'
  notify(message.slice(0, 180))
}
let tail = Promise.resolve()
let version = 0
export function mutate(fn: (db: DB) => void) {
  try {
    const draft = structuredClone(state.db)
    fn(draft)
    const db = dbSchema.parse(draft)
    const n = ++version
    update({ db, saving: true })
    tail = tail.then(async () => {
      try {
        const saved = await host.save(db)
        if (n === version) update({ db: saved, failed: false, saving: false })
      } catch (e) {
        if (n === version) update({ failed: true, saving: false })
        error(e)
      }
    })
    return true
  } catch (e) {
    error(e)
    return false
  }
}
export async function config(settings: Settings) {
  await host.configure(settings)
  update({ settings })
  await readUsage()
}
async function readUsage() {
  if (state.settings.showQuota) {
    const local = await host.readQuota().catch(() => null)
    update({ quota: local || state.db.quota })
  }
}
export async function synchronize() {
  if (state.syncing || !state.ready) return
  update({ syncing: true })
  try {
    await tail
    if (state.failed) throw Error('请先重试本地保存')
    const db = await host.sync(state.db, state.settings)
    if (!mutate((current) => Object.assign(current, merge(current, db)))) return
    await tail
    if (state.failed) throw Error('本机保存失败')
    const lastSync = new Date().toISOString()
    localStorage.setItem('lastSync', lastSync)
    update({ lastSync })
    await readUsage()
    notify('已与 WebDAV 同步')
  } catch (e) {
    error(e)
  } finally {
    update({ syncing: false })
  }
}
async function refresh() {
  if (state.saving || state.failed || state.syncing) return
  const n = version
  try {
    const { db, settings } = await host.read()
    if (n === version && !state.saving) update({ db, settings, ready: true })
  } catch (e) {
    if (!state.ready) update({ failed: true })
    error(e)
  }
}
export async function init() {
  await refresh()
  if (!state.ready) return
  await readUsage()
  const auto = () => {
    if (state.settings.url && state.settings.autoSync && host.native) void synchronize()
  }
  auto()
  window.addEventListener('focus', () => void refresh().then(readUsage))
  window.addEventListener('dayleaf-changed', () => void refresh())
  if (host.desktop)
    setInterval(() => {
      if (!document.hidden) void refresh()
    }, 4000)
  setInterval(() => {
    if (!document.hidden) void readUsage()
  }, 60000)
  setInterval(() => {
    if (!document.hidden) auto()
  }, 5 * 60000)
}
