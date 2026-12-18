// The list: All grouped by state, Ready, Epics, and search results.
import { byPriority, sections, byWorkOrder, byEpic, isCustom, isDoing, visibleEpics, sectionKeys, sectionOf, isDone } from '../../src/model.ts'
import type { EpicGroup } from '../../src/model.ts'
import { ICON, STATUS } from '../glyphs.ts'
import { open, openCreate } from '../actions.ts'
import { beads, byId, epicFor, readySet, search, shortId, shownList, titleOf, epicProgress } from '../data.ts'
import { glyph, html, memo } from '../dom.ts'
import type { Child } from '../dom.ts'
import { render } from '../render.ts'
import { save, state, t, WIDE } from '../state.ts'
import { avatar, empty, listSkeleton, prioGlyph, problemState, statusGlyph, statusKind, statusLabel, swatch, moreButton, groupName, groupGlyph, shortDate, typeMark, epicColor, epicBar, doneWindow, olderDone } from '../ui.ts'

/** Rows drawn per list before "Show more": thousands of rows cost seconds to build. */
const PAGE = 100

/** How many rows each list shows, by list key; reset when the view changes. */
let shown: Record<string, number> = {}

/** Back to the first page of every list: a new tab, a new search, another workspace. */
export function resetShown() {
  shown = {}
}

/** `status: false` where the list already says the state (a status group, Ready): the glyph would repeat it. */
type RowOpts = { inEpic?: boolean; status?: boolean }

export function capped(key: string, list: Bead[], ready: Set<string>, { inEpic = false, status = true }: RowOpts = {}): Child[] {
  const n = shown[key] ?? PAGE
  const rest = list.length - n
  const more = () => {
    shown = { ...shown, [key]: n + PAGE * 5 }
    render({ focus: `more:${key}` })
  }
  return [
    list.slice(0, n).map(
      (b) => html`<${Row} key=${b.id} b=${b} ready=${ready} inEpic=${inEpic} status=${status} cursor=${state.cursor === b.id} started=${state.ui.launched[b.id]} />`
    ),
    rest > 0 ? moreButton(key, PAGE * 5, rest, more) : null
  ]
}

/** On arrival only what is moving is open; with nothing moving, what can start is. */
// In the big view there is room for everything but what is done.
const foldedByDefault = (key: string, doing: number) => (WIDE ? key === 'done' : !(key === 'doing' || (isCustom(key) && isDoing({ status: key })) || (key === 'todo' && doing === 0)))

export function listView() {
  const answer = shownList()
  if (!answer) return listSkeleton()
  if (answer.problem) return problemState(answer.problem, answer.error)
  const m = t()
  const ready = readySet()
  const q = state.ui.query.trim()
  if (q) {
    const found = search(q).sort(byWorkOrder)
    if (!found.length)
      return empty(ICON.search, m.noMatch(q), null, html`<button class="btn" type="button" onClick=${() => openCreate(null, 'task', q)}>${glyph(ICON.add)}${m.createNamed(q)}</button>`)
    if (state.ui.tab === 'epics') return epicsView(ready, found)
    return html`<div role="list" aria-label=${m.search}>${capped('search', found, ready)}</div>`
  }
  if (state.ui.tab === 'ready') {
    const list = answer.beads.filter((b) => ready.has(b.id)).sort(byPriority)
    if (!list.length) return empty(ICON.pause, m.nothingReady, m.nothingReadyHint)
    return html`<div role="list" aria-label=${m.ready}>${capped('ready', list, ready, { status: false })}</div>`
  }
  if (state.ui.tab === 'epics') return epicsView(ready)
  if (!answer.beads.length)
    return empty(ICON.layers, m.noBeads, m.noBeadsHint, html`<button class="btn" type="button" onClick=${() => openCreate(null)}>${glyph(ICON.add)}${m.newBead}</button>`)
  return statusGroups(answer.beads, ready)
}

/** Tasks grouped by state under folding headers: All in the panel, the list in the big view. */
export function statusGroups(beads: Bead[], ready: Set<string>) {
  const groups = sections(beads, ready).filter(([, list]) => list.length)
  const doingCount = groups.find(([key]) => key === 'doing')?.[1].length ?? 0
  return html`
    <div>
      ${groups.map(([key, list]) => {
        const shut = state.ui.collapsed[key] ?? foldedByDefault(key, doingCount)
        const toggle = () => {
          state.ui.collapsed = { ...state.ui.collapsed, [key]: !shut }
          render()
          save()
        }
        return html`
          <section key=${key} aria-label=${groupName(key)}>
            <button class="group-h" type="button" data-k=${`g:${key}`} aria-expanded=${String(!shut)} onClick=${toggle}>
              ${glyph(ICON.chevron, 'chev')}${groupGlyph(key)}${groupName(key)}
              <span class="num">${list.length}</span>${key === 'done' ? doneWindow() : null}
            </button>
            ${shut ? null : html`<div role="list">${capped(`g:${key}`, list, ready, { status: false })}</div>${key === 'done' ? olderDone() : null}`}
          </section>
        `
      })}
    </div>
  `
}

type RowProps = { b: Bead; ready: Set<string>; inEpic: boolean; status: boolean; cursor: boolean; started?: string }

/** One task: priority, short id, state, title, holder; a second line only when it says something. Redrawn only when its props change. */
const Row = memo(({ b, ready, inEpic, status, cursor, started }: RowProps) => {
  const m = t()
  const kind = statusKind(b, ready)
  const epic = inEpic ? null : epicFor(b)
  const launched = kind !== 'done' && kind !== 'doing' ? started : undefined
  const late = b.due_at && Date.parse(b.due_at) < Date.now()
  const meta = [
    // Without the glyph, what the group heading does not say is spelled out.
    !status && (kind === 'deferred' || kind === 'pinned') && !isCustom(b.status) ? html`<span class="state">${glyph(STATUS[kind], `st ${kind}`)}<span class="t">${statusLabel(b.status)}</span></span>` : null,
    epic ? html`<span class="chip">${swatch(epic.id)}<span class="t">${epic.title}</span></span>` : null,
    kind === 'waiting' && b.waits_on?.length
      ? html`<span class="waits" title=${m.waitsOn(b.waits_on.map(titleOf).join(', '))}><span class="t">${m.waitsOn(b.waits_on.map(shortId).join(', '))}</span></span>`
      : null,
    launched ? html`<span class="launched">${glyph(ICON.agent)}<span class="t">${m.launchedBy(launched)}</span></span>` : null,
    b.due_at && kind !== 'done'
      ? html`<span class=${`due${late ? ' late' : ''}`} title=${m.due}>
          ${glyph(ICON.calendar)}<span class="t">${shortDate(b.due_at)}</span>
        </span>`
      : null
  ].filter(Boolean)
  return html`
    <button
      class=${`row${kind === 'done' ? ' closed' : ''}${status ? '' : ' bare'}${cursor ? ' cursor' : ''}`}
      type="button"
      role="listitem"
      data-row=${b.id}
      data-k=${`row:${b.id}`}
      title=${`${b.id} · ${statusLabel(b.status)}`}
      onClick=${() => open(b.id)}
    >
      ${prioGlyph(b.priority)}
      <span class="id num">${shortId(b.id)}</span>
      ${status ? statusGlyph(b, ready) : null}
      <span class="title">
        ${typeMark(b.issue_type)}${b.title}
      </span>
      ${b.assignee ? avatar(b.assignee) : html`<span />`}
      ${meta.length ? html`<span class="meta">${meta}</span>` : null}
    </button>
  `
})

// A search reveals its matches without overwriting the user's saved expansion state.
let lastScope = ''
const collapsedMatches = new Set<string>()

/** Both views share the same tree. The sidebar and board remember expansion separately. */
export function epicsView(ready: Set<string>, matches?: Bead[]) {
  const m = t()
  const kept = matches && new Set(matches.map(b => b.id))
  const scope = kept ? JSON.stringify([state.ws, state.ui.query, state.ui.filters]) : ''
  if (scope !== lastScope) {
    lastScope = scope
    collapsedMatches.clear()
  }
  // A search may also return older completed work outside the current window.
  const all = beads()
  const older = matches?.filter(b => !byId().has(b.id))
  const { epics, loose } = byEpic(older?.length ? [...all, ...older] : all)
  if (!epics.length && !matches && !WIDE)
    return empty(ICON.layers, m.noEpics, m.noEpicsHint, html`<button class="btn" type="button" onClick=${() => openCreate(null, 'epic')}>${glyph(ICON.add)}${m.newEpic}</button>`)
  const visible = (kids: Bead[]) => kept ? kids.filter(b => kept.has(b.id)) : kids
  const roots = kept ? visibleEpics(epics, kept) : epics
  const outside = visible(loose)
  const draw = (group: EpicGroup | null, nested = false): Child => {
    const epic = group?.epic
    const id = epic?.id ?? '__none'
    const key = (WIDE ? 'ew:' : 'e:') + id
    // Existing sidebar preferences use the unprefixed id.
    const savedKey = WIDE ? key : id
    const kids = group ? visible(group.children) : outside
    const sub = group?.subepics ?? []
    const title = epic?.title ?? m.noEpic
    const { done, total } = group
      ? epicProgress(id, group.done, group.total)
      : { done: 0, total: outside.length }
    const count = epic && total ? `${done}/${total}` : String(total)
    const defaultOpen = !nested && (WIDE || sub.length > 0)
    const expanded = kept ? !collapsedMatches.has(key) : (state.ui.epicsOpen[savedKey] ?? defaultOpen)
    const toggle = () => {
      if (kept) {
        if (expanded) collapsedMatches.add(key)
        else collapsedMatches.delete(key)
        render()
        return
      }
      state.ui.epicsOpen = { ...state.ui.epicsOpen, [savedKey]: !expanded }
      render()
      save()
    }
    const mark = html`<span style=${epic ? `color:${epicColor(id)}` : ''} class=${epic ? '' : 'muted'} aria-hidden="true" dangerouslySetInnerHTML=${{ __html: epic ? ICON.epic : ICON.layers }} />`
    const bar = epic && total ? epicBar(epic, done, total) : null
    const add = epic && html`<button class="btn ghost sm" type="button" onClick=${() => openCreate({ id, title })}>${glyph(ICON.add)}${m.addBead}</button>`
    const counts = WIDE && group ? sectionKeys(true)
      .filter(k => k !== 'done' && !isDone({ status: k }))
      .map(k => [k, group.children.filter(c => sectionOf(c, ready) === k).length] as const)
      .filter(([, n]) => n) : []
    return html`
      <section key=${key} data-epic=${id} class=${WIDE ? 'epic-block' : 'epic-side'}>
        ${WIDE ? html`<div class="epic-head">
          <button type="button" class="epic-fold" data-k=${key} aria-expanded=${String(expanded)} aria-label=${title} onClick=${toggle}>${glyph(ICON.chevron, 'chev')}</button>
          ${epic ? html`<button type="button" class="epic-title" title=${title} onClick=${() => open(id)}>${mark}<span class="t">${title}</span></button>`
            : html`<span class="epic-title">${mark}<span class="t">${title}</span></span>`}
          <span class="epic-counts">${counts.map(([k, n]) => html`<span key=${k} title=${groupName(k)}>${groupGlyph(k)}${n}</span>`)}</span>
          <span class="epic-progress">${bar}<span class="num">${count}</span></span>
          ${add}
        </div>` : html`<button class="epic-h" type="button" data-k=${key} title=${title} aria-expanded=${String(expanded)} onClick=${toggle}>
          ${glyph(ICON.chevron, 'chev')}${mark}<span class="title">${title}</span><span class="muted num">${count}</span>${bar}
        </button>`}
        ${expanded && sub.length ? html`<div class="epic-branches">${sub.map(child => draw(child, true))}</div>` : null}
        ${expanded && kids.length ? html`<div role="list">${capped(key, kids, ready, { inEpic: true })}</div>` : null}
        ${expanded && WIDE && !sub.length && !kids.length && !total ? html`<p class="empty-line epic-empty">${m.noChildren}</p>` : null}
        ${expanded && epic && !WIDE ? html`<div class="epic-acts">
          <button class="btn ghost sm" type="button" onClick=${() => open(id)}>${glyph(ICON.layers)}${m.epicDetail}</button>
          ${add}
        </div>` : null}
      </section>
    `
  }
  return html`<div class=${WIDE ? 'epics-wide' : 'epic-tree'}>${roots.map(g => draw(g))}${outside.length ? draw(null) : null}</div>`
}
