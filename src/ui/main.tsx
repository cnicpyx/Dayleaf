import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import {
  CalendarDays,
  CheckCheck,
  CircleCheckBig,
  Cloud,
  CloudCheck,
  Ellipsis,
  FileText,
  Inbox,
  Keyboard,
  ListChecks,
  PanelLeft,
  Plus,
  RefreshCw,
  Search,
  Settings,
  SquareM,
  Star,
  Sun,
  X,
} from 'lucide-react'
import { dayKey, liveTasks, localDate, livePages, type Task } from '../core/model'
import { Calendar, ctrl, Modal, QuotaBar, readable } from './common'
import { Preferences, EditTask, PageDialog, SearchDialog } from './dialogs'
import { Editor, type EditorAPI } from './Editor'
import { Tasks } from './Tasks'
import { Compact } from './Compact'
import { init, mutate, synchronize, useStore } from './state'
import './styles.css'

const views = [
  { id: 'today', label: '今天', Icon: Sun },
  { id: 'all', label: '全部待办', Icon: Inbox },
  { id: 'star', label: '星标', Icon: Star },
  { id: 'done', label: '已完成', Icon: CircleCheckBig },
]
type Dialog = 'general' | 'sync' | 'add' | 'page' | 'search' | 'shortcuts' | Task | null
const narrow = () => window.matchMedia('(max-width: 780px)').matches
const shortcuts = [
  ['快速添加待办', 'N'],
  ['全局搜索', ctrl + ' K'],
  ['切换清单与 Markdown', ctrl + ' M'],
  ['保存 Markdown', ctrl + ' S'],
  ['关闭浮层', 'Esc'],
]
function App() {
  const { ready, db, settings, saving, failed, syncing, notice, lastSync } = useStore()
  const [view, setView] = useState(localStorage.getItem('view') || 'inbox')
  const [collapsed, collapse] = useState(localStorage.getItem('collapsed') === 'true')
  const [drawer, show] = useState(false)
  const [modal, dialog] = useState<Dialog>(null)
  const [markdown, mode] = useState(localStorage.getItem('mode') === 'markdown')
  const [, clock] = useState(0)
  const editor = useRef<EditorAPI>(null)
  const scroll = useRef<HTMLElement>(null)
  const pages = livePages(db).sort((a, b) =>
    a.id === 'inbox' ? -1 : b.id === 'inbox' ? 1 : a.name.localeCompare(b.name, 'zh'),
  )
  const page = pages.find((p) => p.id === view)
  const isMd = page && markdown
  const tasks = liveTasks(db)
  const today = dayKey()
  const day = view === 'today' ? today : view.startsWith('date:') ? view.slice(5) : null
  const header = page?.name || views.find((v) => v.id === view)?.label || (day && readable(day))
  const shown = tasks.filter((t) =>
    page
      ? t.pageId === view
      : day
        ? t.due === day
        : view === 'star'
          ? t.starred && !t.doneAt
          : view === 'done'
            ? t.doneAt
            : true,
  )
  const pending = tasks.filter((t) => !t.doneAt)
  const counts: Record<string, number> = {
    today: pending.filter((t) => t.due === today).length,
    star: pending.filter((t) => t.starred).length,
    all: pending.length,
    done: tasks.length - pending.length,
  }
  function flush() {
    return editor.current?.flush() ?? true
  }
  function go(id: string, forceList = false) {
    if (!flush()) return
    localStorage.setItem('view', id)
    setView(id)
    if (forceList) setMode(false)
    dialog(null)
    show(false)
    scroll.current?.scrollTo(0, 0)
  }
  function setMode(md: boolean) {
    if (!md && !flush()) return
    mode(md)
    localStorage.setItem('mode', md ? 'markdown' : 'list')
  }
  function open(value: Dialog) {
    if (!flush()) return
    dialog(value)
    show(false)
  }
  function panel() {
    if (narrow()) show(!drawer)
    else {
      collapse(!collapsed)
      localStorage.setItem('collapsed', String(!collapsed))
    }
  }
  function sync() {
    if (!flush()) return
    if (settings.url) void synchronize()
    else open('sync')
  }
  useEffect(() => {
    const interval = setInterval(() => clock(Date.now()), 30000)
    return () => clearInterval(interval)
  }, [])
  useEffect(() => {
    if (ready && !header) go('inbox')
  }, [ready, header])
  useEffect(() => {
    function back(e: Event) {
      if (drawer) {
        e.preventDefault()
        show(false)
      }
    }
    function key(e: KeyboardEvent) {
      if (modal || document.querySelector('dialog[open]') || e.isComposing) return
      const tag = (e.target as HTMLElement).tagName
      const mod = e.ctrlKey || e.metaKey
      const key = e.key.toLowerCase()
      if (mod && key === 'k') {
        e.preventDefault()
        open('search')
      } else if (mod && key === 'm' && page) {
        e.preventDefault()
        setMode(!markdown)
      } else if (key === 'escape') show(false)
      else if (!mod && !e.altKey && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
        if (key === 'n') {
          e.preventDefault()
          go(view === 'done' ? 'inbox' : view, true)
          requestAnimationFrame(() => document.getElementById('new-task')?.focus())
        }
        if (key === '?') open('shortcuts')
      }
    }
    window.addEventListener('keydown', key)
    window.addEventListener('dayleaf-back', back)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('dayleaf-back', back)
    }
  })
  if (!ready)
    return (
      <div className="loading">
        {failed ? (
          <>
            <p>本地清单读取失败，请检查数据文件。</p>
            <button className="secondary" onClick={() => location.reload()}>
              重新打开
            </button>
          </>
        ) : (
          '正在打开页间…'
        )}
      </div>
    )
  const close = () => dialog(null)
  return (
    <div className={'app ' + (collapsed ? 'collapsed ' : '') + (drawer ? 'drawer' : '')}>
      {drawer && <div className="veil" onClick={() => show(false)} />}
      <aside>
        <div className="brand">
          <img alt="" src="./leaf.svg" />
          Dayleaf
          <button className="icon mobile-only" aria-label="关闭侧栏" onClick={() => show(false)}>
            <X />
          </button>
        </div>
        <button className="search" onClick={() => open('search')}>
          <Search />
          搜索 <kbd>{ctrl} K</kbd>
        </button>
        <div className="navigation">
          <nav>
            {views.map(({ id, label, Icon }) => (
              <button className={view === id ? 'active' : ''} key={id} onClick={() => go(id)}>
                <Icon />
                {label}
                <small>{counts[id]}</small>
              </button>
            ))}
          </nav>
          <div className="nav-label">
            我的页面
            <button className="icon" title="新建页面" aria-label="新建页面" onClick={() => open('add')}>
              <Plus />
            </button>
          </div>
          <nav>
            {pages.map((p) => (
              <button key={p.id} className={view === p.id ? 'active' : ''} onClick={() => go(p.id)}>
                <FileText />
                <span>{p.name}</span>
              </button>
            ))}
          </nav>
        </div>
        <Calendar
          selected={day || today}
          select={(d) => go(d === today ? 'today' : 'date:' + d)}
          marked={new Set(pending.flatMap((t) => (t.due ? [t.due] : [])))}
        />
        <div className="bottom-nav">
          <button onClick={() => open('general')}>
            <Settings />
            设置
          </button>
          <button
            className="icon"
            title="键盘快捷键"
            aria-label="键盘快捷键"
            onClick={() => open('shortcuts')}
          >
            <Keyboard />
          </button>
        </div>
      </aside>
      <main>
        <header>
          <button className="icon panel" title="切换侧栏" aria-label="切换侧栏" onClick={panel}>
            <PanelLeft />
          </button>
          <div className="divider" />
          {page ? (
            <div className="tabs">
              <button className={!markdown ? 'selected' : ''} onClick={() => setMode(false)}>
                <ListChecks />
                清单
              </button>
              <button className={markdown ? 'selected' : ''} onClick={() => setMode(true)}>
                <SquareM />
                Markdown
              </button>
            </div>
          ) : (
            <div className="crumb">{day ? '日历' : '待办视图'}</div>
          )}
          <div className="spacer" />
          {failed ? (
            <button className="plain danger" onClick={() => mutate(() => {})}>
              保存失败，重试
            </button>
          ) : (
            <button
              className="sync"
              onClick={sync}
              disabled={syncing}
              aria-label={settings.url ? '立即同步' : '设置 WebDAV 同步'}
              title={
                settings.url
                  ? lastSync
                    ? '上次同步于 ' + new Date(lastSync).toLocaleString()
                    : '立即同步'
                  : '设置 WebDAV 同步'
              }
            >
              {syncing ? <RefreshCw className="spin" /> : settings.url ? <CloudCheck /> : <Cloud />}
              <span>
                {syncing ? '正在同步' : saving ? '正在保存' : settings.url ? '立即同步' : '已保存到本地'}
              </span>
            </button>
          )}
          <button className="icon" aria-label="搜索待办" title="搜索" onClick={() => open('search')}>
            <Search />
          </button>
          {page && (
            <button className="icon" aria-label="页面设置" title="页面设置" onClick={() => open('page')}>
              <Ellipsis />
            </button>
          )}
        </header>
        <section className="scroll" ref={scroll}>
          <div className="sheet">
            <div className="title-line">
              <h1>{header}</h1>
            </div>
            <div className="subtitle">
              <CalendarDays />
              {readable(day || today)} 星期{'日一二三四五六'[localDate(day || today).getDay()]}
              <i />{' '}
              {view === 'done'
                ? shown.length + ' 项已完成'
                : shown.filter((t) => !t.doneAt).length + ' 项待办'}
            </div>
            {isMd ? (
              <Editor key={page.id} page={page} ref={editor} />
            ) : (
              <Tasks key={view} tasks={shown} view={view} pageId={page?.id} selected={day} open={open} />
            )}
          </div>
        </section>
        <QuotaBar open={() => open('general')} />
      </main>
      {notice && (
        <div className="notice" role="status">
          <CheckCheck />
          {notice.message}
          {notice.action && <button onClick={notice.action}>{notice.label}</button>}
        </div>
      )}
      {modal === 'general' || modal === 'sync' ? (
        <Preferences initial={modal} close={close} />
      ) : modal === 'page' || modal === 'add' ? (
        <PageDialog page={modal === 'page' ? page : undefined} close={close} go={go} />
      ) : modal === 'search' ? (
        <SearchDialog close={close} go={go} editTask={dialog} />
      ) : modal === 'shortcuts' ? (
        <Modal title="键盘快捷键" close={close}>
          {shortcuts.map(([label, key]) => (
            <div className="shortcut" key={key}>
              {label}
              <kbd>{key}</kbd>
            </div>
          ))}
        </Modal>
      ) : modal ? (
        <EditTask task={modal} close={close} />
      ) : null}
    </div>
  )
}
const mini = window.dayleaf && location.hash === '#compact'
createRoot(document.getElementById('root')!).render(mini ? <Compact /> : <App />)
if (!mini) void init()
