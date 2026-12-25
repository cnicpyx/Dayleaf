import { useState } from 'react'
import {
  ArrowDownWideNarrow,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ChevronRight,
  Plus,
  Repeat2,
  Star,
} from 'lucide-react'
import { dayKey, edit, progress, toggle, repeats, add, byDate, type Task } from '../core/model'
import { Checkbox, DateFields, Modal, relative, type Schedule } from './common'
import { mutate, notify, useStore } from './state'
const none: Schedule = { due: null, repeat: 'none' }
function Composer({
  pageId,
  selected,
  starred,
}: {
  pageId: string
  selected: string | null
  starred: boolean
}) {
  const [title, text] = useState('')
  const [schedule, date] = useState<Schedule>({ ...none, due: selected })
  const [popup, open] = useState<Schedule | null>(null)
  function save() {
    if (title.trim() && mutate((d) => add(d, title, { ...schedule, pageId, starred }))) {
      text('')
      date({ ...none, due: selected })
      document.getElementById('new-task')?.focus()
    }
  }
  return (
    <>
      <div className="composer">
        <Plus className="leading" />
        <input
          id="new-task"
          aria-label="添加待办"
          maxLength={4096}
          placeholder="添加一项待办…"
          value={title}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) save()
          }}
          onChange={(e) => text(e.target.value)}
        />
        <button
          className={'date-button ' + (schedule.due ? 'set' : '')}
          onClick={() => open(schedule)}
          title="目标日期与重复"
          aria-label="目标日期与重复"
        >
          {schedule.due ? (
            <>
              <CalendarDays />
              {relative(schedule.due)}
              {schedule.repeat !== 'none' && <Repeat2 />}
            </>
          ) : (
            <>
              <CalendarPlus />
              <span>日期</span>
            </>
          )}
        </button>
        <button
          className="primary"
          aria-label="添加"
          onClick={() => (title.trim() ? save() : document.getElementById('new-task')?.focus())}
        >
          添加
        </button>
      </div>
      {popup && (
        <Modal title="目标日期与重复" close={() => open(null)}>
          <div className="fields">
            <DateFields value={popup} set={open} />
            {popup.repeat !== 'none' && <p>完成后将自动安排下一次，并保留本次完成记录。</p>}
          </div>
          <div className="actions">
            <button className="secondary" onClick={() => open(null)}>
              取消
            </button>
            <button
              className="primary"
              onClick={() => {
                date(popup)
                open(null)
                document.getElementById('new-task')?.focus()
              }}
            >
              确定
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
function Item({ t, showPage, open }: { t: Task; showPage: boolean; open: (t: Task) => void }) {
  const { db } = useStore()
  const pct = progress(t)
  const overdue = !t.doneAt && t.due && t.due < dayKey()
  const done = () => {
    let next = ''
    if (
      mutate((d) => {
        const task = d.tasks.find((v) => v.id === t.id)!
        toggle(d, task)
        if (t.repeat !== 'none') next = task.due!
      }) &&
      next
    )
      notify('本次已完成，下次目标为 ' + relative(next))
  }
  return (
    <div className={'task ' + (t.doneAt ? 'completed ' : '') + (overdue ? 'overdue' : '')}>
      <Checkbox title={t.title} checked={!!t.doneAt} onChange={done} />
      <button className="task-body" onClick={() => open(t)}>
        <span className="t-main">
          <span className="t-title">{t.title}</span>
          {t.note && <small>{t.note}</small>}
          {showPage && <small>{db.pages.find((v) => v.id === t.pageId)?.name}</small>}
        </span>
        {t.due && (
          <span className="deadline" title={'目标日期 ' + t.due + ' · ' + repeats[t.repeat]}>
            <span>
              <CalendarDays />
              {relative(t.due)}
              {t.repeat !== 'none' && <Repeat2 />}
            </span>
            {!t.doneAt && (
              <span className="time" title="从设置到目标日结束已过的时间">
                <span className="meter" role="progressbar" aria-label="时间进度" aria-valuenow={pct!}>
                  <i style={{ width: pct + '%' }} />
                </span>
                {overdue ? '已逾期' : pct + '%'}
              </span>
            )}
          </span>
        )}
      </button>
      <button
        aria-label={t.starred ? '取消星标' : '添加星标'}
        className={'icon star ' + (t.starred ? 'on' : '')}
        onClick={() => mutate((d) => edit(d.tasks.find((v) => v.id === t.id)!, { starred: !t.starred }))}
      >
        <Star />
      </button>
    </div>
  )
}
export function Tasks({
  tasks,
  pageId,
  selected,
  view,
  open,
}: {
  tasks: Task[]
  pageId?: string
  selected: string | null
  view: string
  open: (t: Task) => void
}) {
  const [sort, sortBy] = useState(localStorage.getItem('sort') || 'created')
  const [expanded, expand] = useState(false)
  const onlyDone = view === 'done'
  const active = tasks.filter((t) => !t.doneAt)
  const done = tasks.filter((t) => t.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!))
  active.sort((a, b) =>
    sort === 'due'
      ? byDate(a, b)
      : sort === 'star'
        ? Number(b.starred) - Number(a.starred) || byDate(a, b)
        : a.createdAt.localeCompare(b.createdAt),
  )
  const row = (t: Task) => <Item key={t.id} t={t} showPage={!pageId} open={open} />
  return (
    <>
      {!onlyDone && <Composer pageId={pageId || 'inbox'} selected={selected} starred={view === 'star'} />}
      {active.length > 0 && (
        <>
          <div className="list-head">
            <h3>
              待办 <span>{active.length}</span>
            </h3>
            <label className="sort">
              <ArrowDownWideNarrow />
              <select
                aria-label="排序方式"
                value={sort}
                onChange={(e) => {
                  sortBy(e.target.value)
                  localStorage.setItem('sort', e.target.value)
                }}
              >
                <option value="created">添加顺序</option>
                <option value="due">目标日期</option>
                <option value="star">星标优先</option>
              </select>
              <ChevronDown />
            </label>
          </div>
          {active.map(row)}
        </>
      )}
      {done.length > 0 && (
        <div className="done-group">
          {!onlyDone && (
            <button className="disclose" onClick={() => expand(!expanded)}>
              {expanded ? <ChevronDown /> : <ChevronRight />}已完成 <span>{done.length}</span>
            </button>
          )}
          {(expanded || onlyDone) && done.map(row)}
        </div>
      )}
      {!active.length && (!done.length || (!onlyDone && !expanded)) && (
        <div className="empty">
          <img src="./hills.png" alt="" draggable={false} />
          <h3>
            {onlyDone
              ? '还没有完成记录'
              : done.length
                ? '待办都完成了'
                : view === 'star'
                  ? '还没有星标待办'
                  : selected
                    ? '这天还没有安排'
                    : '清单还是空的'}
          </h3>
          <p>
            {onlyDone ? (
              '勾选完成的待办会保留在这里'
            ) : done.length ? (
              '休息一下，享受留白的时间。'
            ) : view === 'star' ? (
              '点击待办右侧的星星，标记重要事项'
            ) : (
              <>
                <span className="desktop-hint">
                  按 <kbd>N</kbd> 快速添加，或
                </span>
                在上方写下第一件事
              </>
            )}
          </p>
        </div>
      )}
    </>
  )
}
