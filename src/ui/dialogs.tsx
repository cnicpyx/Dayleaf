import { useState } from 'react'
import { Check, Cloud, FileText, PanelsTopLeft, Search, Settings2, Star, Trash2 } from 'lucide-react'
import { checkUrl } from '../core/sync'
import {
  cleanFolder,
  createPage,
  edit,
  livePages,
  liveTasks,
  settingsSchema,
  tick,
  type Page,
  type Task,
} from '../core/model'
import { renderMarkdown } from '../core/markdown'
import { config, mutate, notify, synchronize, useStore } from './state'
import { DateFields, Modal, relative, type Close } from './common'
import { android, desktop, native } from './bridge'

export function Preferences({ initial, close }: { initial: 'general' | 'sync'; close: Close }) {
  const { settings, quota, lastSync } = useStore()
  const [tab, setTab] = useState(initial)
  const [s, set] = useState(settings)
  const [message, msg] = useState('')
  const [busy, wait] = useState(false)
  const [folder, path] = useState('./' + s.folder + '/')
  const save = async (run = false) => {
    wait(true)
    msg('')
    try {
      if (!s.url && run) throw Error('请输入 WebDAV 地址')
      if (s.url) checkUrl(s.url)
      await config(settingsSchema.parse({ ...s, folder: cleanFolder(folder) }))
      close()
      if (run) void synchronize()
      else notify('设置已保存')
    } catch (e) {
      msg((e as Error).name === 'ZodError' ? '请使用相对图片目录，例如 ./assets/' : (e as Error).message)
    } finally {
      wait(false)
    }
  }
  function item(key: 'showQuota' | 'shareQuota' | 'autoSync', label: string) {
    return (
      <label className="setting-row">
        {label}
        <input
          type="checkbox"
          role="switch"
          checked={s[key]}
          onChange={(e) => set({ ...s, [key]: e.target.checked })}
        />
      </label>
    )
  }
  return (
    <Modal title="设置" close={close} wide>
      <div className="tabs">
        <button className={tab === 'general' ? 'selected' : ''} onClick={() => setTab('general')}>
          <Settings2 />
          通用
        </button>
        <button className={tab === 'sync' ? 'selected' : ''} onClick={() => setTab('sync')}>
          <Cloud />
          WebDAV 同步
        </button>
      </div>
      <div className="fields">
        {tab === 'general' ? (
          <>
            <label>
              图片保存目录
              <input value={folder} onChange={(e) => path(e.target.value)} />
            </label>
            <p>
              插入或粘贴的图片会复制到
              {desktop
                ? '清单目录下的指定文件夹'
                : android
                  ? '应用私有目录下的指定文件夹'
                  : '浏览器本地数据库'}
              ，每张最多 6 MiB。修改路径只影响新图片。
            </p>
            {desktop && (
              <button
                className="secondary"
                onClick={() => {
                  void window.dayleaf?.invoke('compact', {})
                  close()
                }}
              >
                <PanelsTopLeft />
                打开置顶待办小窗
              </button>
            )}
            <div className="rule" />
            {item('showQuota', '底部显示 Codex 额度')}
            <p>
              {desktop
                ? '只读取本机 Codex 会话中的额度记录。套餐、用量与重置时间以最近记录为准，每分钟检查一次。'
                : '可在桌面端开启额度同步，随后通过 WebDAV 获取最近的记录。'}
            </p>
            {s.showQuota && quota && <p>上次记录于 {new Date(quota.capturedAt).toLocaleString('zh-CN')}</p>}
            <div className="rule" />
            <div className="about">
              <img src="./leaf.svg" alt="" />
              Dayleaf · 页间 <small>1.0.0</small>
            </div>
            <p>
              {desktop
                ? '默认数据目录为 ~/.dayleaf/。命令行和应用共享清单。'
                : android
                  ? '可长按桌面添加页间小组件。'
                  : '当前使用浏览器预览，本地数据与安装版相互独立。'}
            </p>
          </>
        ) : (
          <>
            <label>
              WebDAV 目录地址
              <input
                type="url"
                placeholder="https://dav.example.com/dayleaf/"
                value={s.url}
                onChange={(e) =>
                  set({ ...s, url: e.target.value, password: s.url !== e.target.value ? '' : s.password })
                }
              />
            </label>
            <div className="pair">
              <label>
                用户名
                <input
                  autoComplete="off"
                  value={s.username}
                  onChange={(e) => set({ ...s, username: e.target.value, password: '' })}
                />
              </label>
              <label>
                密码或应用密码
                <input
                  type="password"
                  autoComplete="new-password"
                  value={s.password}
                  onChange={(e) => set({ ...s, password: e.target.value })}
                />
              </label>
            </div>
            <p>
              {native
                ? '使用已有的 HTTPS 目录，同步页面、任务与图片。' +
                  (desktop ? '凭据以明文保存在本机配置文件，请使用专用的应用密码。' : '凭据在本机加密保存。')
                : '浏览器预览不连接 WebDAV。请在安装版中配置。'}
            </p>
            {s.url.startsWith('http:') && <p className="danger">HTTP 会以明文传输凭据和内容。</p>}
            <div className="rule" />
            {item('autoSync', '启动时及使用期间每 5 分钟同步')}
            {desktop && item('shareQuota', '同步 Codex 额度摘要到其他设备')}
            {desktop && <p>默认关闭。只上传套餐、额度和重置记录。关闭后保留上次同步的摘要。</p>}
            {lastSync && <p>上次同步于 {new Date(lastSync).toLocaleString('zh-CN')}</p>}
          </>
        )}
        {message && (
          <p role="alert" className="danger">
            {message}
          </p>
        )}
      </div>
      <div className="actions">
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button
          disabled={busy}
          className={tab === 'sync' && native ? 'secondary' : 'primary'}
          onClick={() => void save()}
        >
          保存
        </button>
        {tab === 'sync' && native && (
          <button disabled={busy} className="primary" onClick={() => void save(true)}>
            保存并同步
          </button>
        )}
      </div>
    </Modal>
  )
}
export function EditTask({ task, close }: { task: Task; close: Close }) {
  const { db } = useStore()
  const [t, set] = useState(task)
  const [confirm, ask] = useState(false)
  const [message, msg] = useState('')
  function commit(remove = false) {
    const current = db.tasks.find((v) => v.id === task.id)
    if (!current || current.updatedAt !== task.updatedAt) {
      msg('任务已在其他位置更新，请重新打开')
      return
    }
    if (
      mutate((d) =>
        edit(
          d.tasks.find((v) => v.id === t.id)!,
          remove
            ? { deleted: true }
            : {
                title: t.title,
                note: t.note,
                pageId: t.pageId,
                due: t.due,
                repeat: t.repeat,
                starred: t.starred,
              },
        ),
      )
    ) {
      close()
      if (remove)
        notify('已删除待办', () =>
          mutate((d) => edit(d.tasks.find((v) => v.id === t.id)!, { deleted: false })),
        )
    } else msg('请检查日期与标题')
  }
  return (
    <Modal title="编辑待办" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          commit()
        }}
      >
        <div className="fields">
          <div className="inline">
            <input
              aria-label="待办标题"
              data-focus
              value={t.title}
              maxLength={4096}
              required
              onChange={(e) => set({ ...t, title: e.target.value })}
            />
            <button
              type="button"
              aria-label="星标"
              aria-pressed={t.starred}
              className={'icon star ' + (t.starred ? 'on' : '')}
              onClick={() => set({ ...t, starred: !t.starred })}
            >
              <Star />
            </button>
          </div>
          <textarea
            aria-label="备注"
            placeholder="添加备注…"
            rows={3}
            value={t.note}
            onChange={(e) => set({ ...t, note: e.target.value })}
          />
          <DateFields value={t} set={(v) => set({ ...t, ...v })} />
          <label>
            所属页面
            <select value={t.pageId} onChange={(e) => set({ ...t, pageId: e.target.value })}>
              {livePages(db).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {message && <p className="danger">{message}</p>}
        </div>
        <div className="actions">
          <button type="button" className="plain danger" onClick={() => (confirm ? commit(true) : ask(true))}>
            <Trash2 />
            {confirm ? '确认删除' : '删除'}
          </button>
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button type="submit" disabled={!t.title.trim()} className="primary">
            <Check />
            保存
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function PageDialog({ page, close, go }: { page?: Page; close: Close; go: (id: string) => void }) {
  const [name, set] = useState(page?.name || '')
  const [confirm, ask] = useState(false)
  const save = (deleted = false) => {
    let id = 'inbox'
    if (
      mutate((d) => {
        if (!page) id = createPage(d, name).id
        else {
          const p = d.pages.find((p) => p.id === page.id)!
          Object.assign(p, { name: deleted ? p.name : name.trim(), updatedAt: tick(p.updatedAt), deleted })
          if (!deleted) id = p.id
        }
      })
    ) {
      go(id)
      close()
      if (deleted)
        notify('页面已删除', () =>
          mutate((d) => {
            const p = d.pages.find((v) => v.id === page!.id)!
            Object.assign(p, { deleted: false, updatedAt: tick(p.updatedAt) })
          }),
        )
    }
  }
  return (
    <Modal title={page ? '页面设置' : '新建页面'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <label>
          页面名称
          <input
            data-focus
            value={name}
            placeholder="无标题"
            maxLength={120}
            onChange={(e) => set(e.target.value)}
            required
          />
        </label>
        {confirm && <p className="danger">删除后，页面内的文字与待办也会一起移除。</p>}
        <div className="actions">
          {page && page.id !== 'inbox' && (
            <button type="button" className="plain danger" onClick={() => (confirm ? save(true) : ask(true))}>
              {confirm ? '确认删除' : '删除页面'}
            </button>
          )}
          <button type="button" onClick={close} className="secondary">
            取消
          </button>
          <button className="primary" disabled={!name.trim()}>
            {page ? '保存' : '创建'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function SearchDialog({
  close,
  go,
  editTask,
}: {
  close: Close
  go: (id: string) => void
  editTask: (t: Task) => void
}) {
  const { db } = useStore()
  const [q, set] = useState('')
  const match = (s: string) => s.toLowerCase().includes(q.toLowerCase().trim())
  const pages = livePages(db)
  const tasks = liveTasks(db).filter((t) => match(t.title + ' ' + t.note))
  const hits = pages.filter((p) => match(p.name) || (q && match(renderMarkdown(db, p))))
  return (
    <Modal title="搜索" close={close} wide>
      <div className="inline">
        <Search />
        <input
          data-focus
          value={q}
          placeholder="搜索待办、备注与页面"
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              if (tasks[0]) editTask(tasks[0])
              else if (hits[0]) go(hits[0].id)
            }
          }}
        />
      </div>
      <div className="results">
        {tasks.map((t) => (
          <button key={t.id} onClick={() => editTask(t)}>
            <span className={t.doneAt ? 'strike' : ''}>{t.title}</span>
            <small>{t.due ? relative(t.due) : pages.find((p) => p.id === t.pageId)?.name}</small>
          </button>
        ))}
        {hits.map((p) => (
          <button key={p.id} onClick={() => go(p.id)}>
            <FileText />
            <span>{p.name}</span>
            <small>页面</small>
          </button>
        ))}
        {!tasks.length && !hits.length && <p>没有匹配的内容</p>}
      </div>
    </Modal>
  )
}
