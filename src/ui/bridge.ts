import { assetPath, dbSchema, fresh, settingsSchema, widget, type DB, type Settings } from '../core/model'
import { synchronize, type DavRequest, type DavResponse } from '../core/sync'
import type { Quota } from '../node/quota'

declare global {
  interface Window {
    dayleaf?: { invoke: (method: string, params: object) => Promise<unknown> }
    DayleafAndroid?: { postMessage: (message: string) => void }
    dayleafReply: (id: string, result: unknown, error: string | null) => void
  }
}
const pending = new Map<string, (value: unknown, error: string | null) => void>()
window.dayleafReply = (id, result, error) => pending.get(id)?.(result, error)
export const desktop = !!window.dayleaf
export const android = !!window.DayleafAndroid
export const native = desktop || android

// Browser previews keep their images in IndexedDB, separate from desktop storage.
async function browserImage(path: string, data?: string) {
  return new Promise<string | null>((resolve, reject) => {
    const open = indexedDB.open('dayleaf', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('images')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const tx = open.result.transaction('images', data ? 'readwrite' : 'readonly')
      const store = tx.objectStore('images')
      const req = data ? store.put(data, path) : store.get(path)
      tx.oncomplete = () => {
        open.result.close()
        resolve(req.result ?? null)
      }
      tx.onabort = () => reject(tx.error)
    }
  })
}
async function call<T>(method: string, params: Record<string, string> | DavRequest = {}): Promise<T> {
  if (window.dayleaf) return (await window.dayleaf.invoke(method, params)) as T
  if (window.DayleafAndroid)
    return await new Promise<T>((resolve, reject) => {
      const id = crypto.randomUUID()
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(Error('本地操作超时'))
      }, 90000)
      pending.set(id, (v, e) => {
        pending.delete(id)
        clearTimeout(timer)
        if (e) reject(Error(e))
        else resolve(v as T)
      })
      window.DayleafAndroid!.postMessage(JSON.stringify({ id, method, params }))
    })
  const p = params as Record<string, string>
  switch (method) {
    case 'read':
      return { data: localStorage.getItem('data'), settings: localStorage.getItem('settings') } as T
    case 'save':
      localStorage.setItem('data', p.data)
      return true as T
    case 'settings':
      localStorage.setItem('settings', p.settings)
      return true as T
    case 'assetWrite':
      return (await browserImage(p.path, p.base64)) as T
    case 'assetRead':
      return (await browserImage(p.path)) as T
    default:
      throw Error('请在桌面或 Android 客户端使用此功能')
  }
}
export async function read() {
  const raw = await call<{ data: string | null; settings: string | null }>('read')
  const db = raw.data === null ? fresh() : dbSchema.parse(JSON.parse(raw.data))
  const settings = settingsSchema.parse(raw.settings === null ? {} : JSON.parse(raw.settings))
  return { db, settings }
}
export async function save(db: DB) {
  const result = await call<string | true>('save', { data: JSON.stringify(db), widget: widget(db) })
  return typeof result === 'string' ? dbSchema.parse(JSON.parse(result)) : db
}
export const configure = (s: Settings) => call('settings', { settings: JSON.stringify(s) })
export const readQuota = () => (desktop ? call<Quota | null>('quota') : Promise.resolve(null))
export const assetRead = (path: string) => call<string | null>('assetRead', { path: assetPath.parse(path) })
const assetWrite = (path: string, base64: string) =>
  call('assetWrite', { path: assetPath.parse(path), base64 })
export async function sync(db: DB, s: Settings) {
  if (desktop) return dbSchema.parse(JSON.parse(await call<string>('sync')))
  return synchronize(db, s, { assetRead, assetWrite, dav: (args) => call<DavResponse>('dav', args) })
}
export async function importImage(file: File, folder: string) {
  const ext = file.type.split('/')[1]
  if (!['png', 'jpeg', 'jpg', 'webp', 'gif', 'avif'].includes(ext))
    throw Error('请选择 PNG、JPEG、WebP、GIF 或 AVIF 图片')
  if (file.size > 6291456) throw Error('图片不能超过 6 MiB')
  const path = folder + '/' + crypto.randomUUID() + '.' + ext
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
  await assetWrite(path, base64)
  return path
}
