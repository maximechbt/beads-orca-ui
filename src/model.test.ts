// `orca plugin test .` runs this in Node; the panel page is plain DOM, so its logic is tested here.
import { assert, test } from 'orca/testing'
import { messages } from './i18n.ts'
import * as model from './model.ts'

const bead = (id: string, status: string, updated_at: string, priority = 2, extra: Partial<Bead> = {}): Bead => ({
  id, title: `Task ${id}`, status, priority, updated_at, ...extra
})
const beads = [
  bead('a', 'open', '2026-01-01', 3),
  bead('b', 'in_progress', '2026-01-02'),
  bead('c', 'in_progress', '2026-01-05'),
  bead('d', 'closed', '2026-01-03'),
  bead('e', 'open', '2026-01-01', 0)
]

test('groups beads: newest in-progress is current', () => {
  const g = model.group(beads)
  assert.equal(g.current?.id, 'c')
  assert.deepEqual(g.inProgress.map((b: Bead) => b.id), ['b'])
  assert.deepEqual(g.todo.map((b: Bead) => b.id), ['e', 'a'])
  assert.deepEqual(g.done.map((b: Bead) => b.id), ['d'])
  assert.equal(model.group([]).current, null)
})

test('an epic in progress is never the current task', () => {
  const g = model.group([bead('E', 'in_progress', '2026-02-01', 1, { issue_type: 'epic' }), bead('t', 'in_progress', '2026-01-01')])
  assert.equal(g.current?.id, 't')
  assert.deepEqual(g.inProgress, [])
})

test('splits All into moving, startable, waiting and done', () => {
  const list = [...beads, bead('w', 'open', '2026-01-04', 1), bead('x', 'blocked', '2026-01-04'), bead('E', 'in_progress', '2026-01-09', 2, { issue_type: 'epic' })]
  const s = Object.fromEntries(model.sections(list, new Set(['a', 'e'])).map(([k, l]: [string, Bead[]]) => [k, l.map((b) => b.id)]))
  assert.deepEqual(s, { doing: ['E', 'c', 'b'], todo: ['e', 'a'], blocked: ['w', 'x'], done: ['d'] })
})

test('groups beads under their nearest epic', () => {
  const b = (id: string, extra: Partial<Bead>) => bead(id, 'open', '2026', 2, extra)
  const { epics, loose } = model.byEpic([
    b('E', { issue_type: 'epic' }),
    b('t', { parent: 'E', status: 'closed' }),
    b('t.1', { parent: 't', status: 'in_progress' }), // grandchild: still under E
    b('lone', {}),
    b('x', { parent: 'y' }), // a cycle has no epic, and must not hang
    b('y', { parent: 'x' })
  ])
  assert.equal(epics.length, 1)
  assert.deepEqual(epics[0].children.map((c: Bead) => c.id), ['t.1', 't'])
  assert.equal(epics[0].done, 1)
  assert.deepEqual(loose.map((c: Bead) => c.id), ['lone', 'x', 'y'])
})

test('searches by every word of title or id', () => {
  const b = bead('demo-ck.2', 'open', '2026', 2, { title: 'Build the payment form' })
  assert.ok(model.matches(b, 'payment FORM'))
  assert.ok(model.matches(b, 'ck.2'))
  assert.ok(!model.matches(b, 'payment receipt'))
})

test('rows drop the id prefix every bead shares, never mid-word', () => {
  assert.equal(model.commonPrefix(['demo-ck.1', 'demo-ck.2', 'demo-sr']), 'demo-')
  assert.equal(model.commonPrefix(['demo-ck.1', 'demo-cl.1']), 'demo-')
  assert.equal(model.commonPrefix(['a-1', 'b-2']), '')
  assert.equal(model.commonPrefix(['only-one']), '')
})

test('initials and hues are stable', () => {
  assert.equal(model.initials('Ada Lovelace'), 'AL')
  assert.equal(model.initials('claude'), 'CL')
  assert.equal(model.initials('  '), '?')
  assert.equal(model.hue('demo-ck'), model.hue('demo-ck'))
  assert.ok(model.hue('demo-ck') >= 0 && model.hue('demo-ck') < 360)
})

test('task text headings become bold lines, everything else stays', () => {
  assert.equal(model.flat('## Goal\nShip it\n### Notes ##\n- #1 is a tag'), '**Goal**\nShip it\n**Notes**\n- #1 is a tag')
})

test('speaks French when Orca does, English otherwise', () => {
  assert.equal(messages('fr-FR').promptFor('a'), 'Lance la tâche a')
  assert.equal(messages('en-US').promptFor('a'), 'Start task a')
  assert.equal(messages('de').all, 'All')
  const en = messages('en') as Record<string, unknown>
  const fr = messages('fr') as Record<string, unknown>
  assert.deepEqual(Object.keys(fr).sort(), Object.keys(en).sort())
})

test('reads and writes estimates in minutes', () => {
  assert.equal(model.parseMinutes('90'), 90)
  assert.equal(model.parseMinutes('1h30'), 90)
  assert.equal(model.parseMinutes('2 h'), 120)
  assert.equal(model.parseMinutes('1d'), 480)
  assert.equal(model.parseMinutes('soon'), null)
  assert.equal(model.parseMinutes('0'), null)
  assert.equal(model.minutes(90), '1 h 30')
  assert.equal(model.minutes(480), '8 h')
  assert.equal(model.minutes(45), '45 min')
})

test('puts each bead in the same group as sections does', () => {
  const ready = new Set(['a', 'e'])
  for (const [key, list] of model.sections(beads, ready)) for (const b of list) assert.equal(model.sectionOf(b, ready), key)
})

test('custom statuses fall where their category says', () => {
  model.useCustomStatuses([
    { name: 'awaiting_review', category: 'wip' },
    { name: 'qa', category: 'active' },
    { name: 'shipped', category: 'done' },
    { name: 'parked', category: 'frozen' }
  ])
  const list = [bead('r', 'awaiting_review', '2026'), bead('q', 'qa', '2026'), bead('w', 'qa', '2026'), bead('s', 'shipped', '2026'), bead('p', 'parked', '2026')]
  // Each custom status is its own group, beside its category's; one that waits stays in its group.
  const groups = (workOrder: boolean) => model.sections(list, new Set(['q']), workOrder).map(([k, l]: [string, Bead[]]) => `${k}:${l.map((b) => b.id)}`)
  assert.deepEqual(groups(false), ['doing:', 'awaiting_review:r', 'todo:', 'qa:q,w', 'blocked:', 'parked:p', 'shipped:s', 'done:'])
  assert.deepEqual(groups(true).slice(0, 4), ['todo:', 'qa:q,w', 'doing:', 'awaiting_review:r'])
  for (const b of list) assert.equal(model.sectionOf(b, new Set(['q'])), b.status)
  assert.deepEqual(model.customStatuses(), ['awaiting_review', 'qa', 'shipped', 'parked'])
  assert.ok(model.isCustom('qa') && !model.isCustom('open'))
  model.useCustomStatuses([])
  assert.equal(model.categoryOf('qa'), 'active')
})


test('custom types follow the built-in ones; states read from their labels', () => {
  model.useCustomTypes(['incident', 'bug'])
  assert.deepEqual(model.allTypes().slice(-2), ['milestone', 'incident'])
  model.useCustomTypes([])
  assert.equal(model.allTypes().length, model.TYPES.length)
  assert.deepEqual(model.stateOf('health:failing'), ['health', 'failing'])
  assert.equal(model.stateOf('frontend'), null)
  assert.equal(model.stateOf(':x'), null)
  assert.equal(model.stateOf('x:'), null)
})

test('loads closed tasks a week back, then a month, a quarter, all', () => {
  const now = Date.parse('2026-11-21T12:00:00Z')
  assert.equal(model.closedSince(7, now), '2026-11-14')
  assert.equal(model.closedSince(0, now), null)
  assert.equal(model.widerWindow(7), 30)
  assert.equal(model.widerWindow(30), 90)
  assert.equal(model.widerWindow(90), 0)
  assert.equal(model.widerWindow(0), null)
})

test('own reads only what an object holds itself', () => {
  assert.equal(model.own({ open: 'Open' }, 'open'), 'Open')
  for (const k of ['constructor', 'toString', '__proto__']) assert.equal(model.own({ open: 'Open' }, k), undefined)
})

test('orders the board as saved, a column the order does not know beside its default neighbour', () => {
  const keys = ['todo', 'doing', 'awaiting_review', 'blocked', 'done']
  assert.deepEqual(model.orderColumns(keys, []), keys)
  assert.deepEqual(model.orderColumns(keys, ['done', 'doing', 'todo', 'blocked']), ['done', 'doing', 'awaiting_review', 'todo', 'blocked'])
  assert.deepEqual(model.orderColumns(['todo', 'done'], ['gone', 'done', 'todo']), ['done', 'todo'])
  assert.deepEqual(model.moveColumn(['a', 'b', 'c', 'd'], 'a', 'c'), ['b', 'c', 'a', 'd'])
  assert.deepEqual(model.moveColumn(['a', 'b', 'c', 'd'], 'd', 'b'), ['a', 'd', 'b', 'c'])
})

// ---------- what a view shows ----------
const mk = (id: string, status: string, extra: Partial<Bead> = {}) => bead(id, status, '2026-01-01', 2, extra)
const ids = (l: Bead[]) => l.map((b) => b.id)
const epicIds = (v: { epics: { epic: Bead }[] }) => v.epics.map((e) => e.epic.id)

test('with Hide done off nothing is hidden', () => {
  const list = [mk('a', 'open'), mk('d', 'closed'), mk('E', 'closed', { issue_type: 'epic' })]
  const v = model.viewOf(list, undefined, { hideDone: false, labels: [] })
  assert.deepEqual(ids(v.beads), ['a', 'd', 'E'])
  assert.deepEqual(epicIds(v), ['E'])
  assert.equal(v.keeps(list[1]), true)
})

test('Hide done drops built-in and custom done beads', () => {
  model.useCustomStatuses([{ name: 'shipped', category: 'done' }])
  const list = [mk('a', 'open'), mk('d', 'closed'), mk('s', 'shipped')]
  const v = model.viewOf(list, undefined, { hideDone: true, labels: [] })
  const keepsShipped = v.keeps(list[2])
  model.useCustomStatuses([])
  assert.deepEqual(ids(v.beads), ['a'])
  assert.equal(keepsShipped, false)
  assert.equal(v.keeps(mk('older', 'closed')), false)
  assert.equal(v.keeps(list[0]), true)
})

test('Hide done drops an epic that is done itself, or whose every child is done', () => {
  const list = [
    mk('E1', 'closed', { issue_type: 'epic' }),
    mk('E2', 'open', { issue_type: 'epic' }),
    mk('E3', 'open', { issue_type: 'epic' }),
    mk('k2', 'closed', { parent: 'E2' })
  ]
  const v = model.viewOf(list, { E2: { done: 13, total: 13 }, E3: { done: 1, total: 2 } }, { hideDone: true, labels: [] })
  assert.deepEqual(epicIds(v), ['E3'])
  assert.deepEqual(ids(v.beads), ['E3'])
  assert.equal(v.keeps(list[1]), false)
})

test('an epic with no children stays; done children leave a kept epic', () => {
  const list = [
    mk('E', 'open', { issue_type: 'epic' }),
    mk('P', 'open', { issue_type: 'epic' }),
    mk('open1', 'open', { parent: 'P' }),
    mk('done1', 'closed', { parent: 'P' })
  ]
  const v = model.viewOf(list, { E: { done: 0, total: 0 }, P: { done: 1, total: 2 } }, { hideDone: true, labels: [] })
  assert.deepEqual(v.epics.map((e: { epic: Bead; children: Bead[] }) => [e.epic.id, ids(e.children)]), [['E', []], ['P', ['open1']]])
})

test('without bd progress an epic is done when its loaded children all are', () => {
  const list = [mk('E', 'open', { issue_type: 'epic' }), mk('k', 'closed', { parent: 'E' })]
  assert.deepEqual(model.viewOf(list, undefined, { hideDone: true, labels: [] }).epics, [])
})

// ---------- the board's done columns ----------
test('the done columns are Done and the custom done statuses, and no other', () => {
  model.useCustomStatuses([
    { name: 'shipped', category: 'done' },
    { name: 'review', category: 'wip' },
    { name: 'parked', category: 'frozen' }
  ])
  const done = model.sectionKeys(true).filter(model.isDoneColumn)
  model.useCustomStatuses([])
  assert.deepEqual(done, ['shipped', 'done'])
})

test('Hide done leaves the done columns out of the board but keeps their place in the order', () => {
  model.useCustomStatuses([{ name: 'shipped', category: 'done' }])
  const keys = model.sectionKeys(true)
  const saved = ['done', 'todo', 'doing', 'blocked', 'shipped']
  const hidden = model.boardColumns(keys, saved, true)
  const shown = model.boardColumns(keys, saved, false)
  model.useCustomStatuses([])
  assert.deepEqual(hidden.shown, ['todo', 'doing', 'blocked'])
  assert.deepEqual(hidden.full, saved)
  assert.deepEqual(shown.shown, saved)
})

test('moving a shown column acts on the full order, so Done keeps its saved place', () => {
  const full = ['todo', 'done', 'doing', 'blocked']
  assert.deepEqual(model.moveColumn(full, 'blocked', 'todo'), ['blocked', 'todo', 'done', 'doing'])
  assert.deepEqual(model.moveColumn(full, 'todo', 'doing'), ['done', 'doing', 'todo', 'blocked'])
})

// ---------- the label selection ----------
const lab = (id: string, status: string, labels: string[], extra: Partial<Bead> = {}) => mk(id, status, { labels, ...extra })
const none = { hideDone: false, labels: [] as string[] }
const shape = (v: { epics: { epic: Bead; children: Bead[] }[] }) => v.epics.map((e) => [e.epic.id, ids(e.children)])

test('a bead shows when it carries any chosen label', () => {
  const list = [lab('a', 'open', ['ui']), lab('b', 'open', ['api']), lab('c', 'open', ['db']), mk('d', 'open')]
  const v = model.viewOf(list, undefined, { ...none, labels: ['ui', 'api'] })
  assert.deepEqual(ids(v.beads), ['a', 'b'])
  assert.equal(v.keeps(list[2]), false)
  assert.equal(v.keeps(list[3]), false)
  assert.deepEqual(ids(v.loose), ['a', 'b'])
})

test('an empty selection means All', () => {
  const list = [lab('a', 'open', ['ui']), mk('d', 'open')]
  assert.deepEqual(ids(model.viewOf(list, undefined, none).beads), ['a', 'd'])
})

test('Hide done and labels combine', () => {
  const list = [lab('a', 'open', ['ui']), lab('b', 'closed', ['ui']), lab('c', 'open', ['db'])]
  const v = model.viewOf(list, undefined, { hideDone: true, labels: ['ui'] })
  assert.deepEqual(ids(v.beads), ['a'])
  assert.equal(v.keeps(list[1]), false)
})

test('an epic shows when it carries a label itself, and then lists all its children', () => {
  const list = [lab('E', 'open', ['ui'], { issue_type: 'epic' }), mk('k1', 'open', { parent: 'E' }), lab('k2', 'open', ['db'], { parent: 'E' })]
  assert.deepEqual(shape(model.viewOf(list, undefined, { ...none, labels: ['ui'] })), [['E', ['k1', 'k2']]])
})

test('an epic matched through its children lists only the matching ones', () => {
  const list = [
    mk('E', 'open', { issue_type: 'epic' }),
    lab('k1', 'open', ['ui'], { parent: 'E' }),
    lab('k2', 'open', ['db'], { parent: 'E' }),
    mk('F', 'open', { issue_type: 'epic' }),
    lab('k3', 'open', ['db'], { parent: 'F' })
  ]
  const v = model.viewOf(list, undefined, { ...none, labels: ['ui'] })
  assert.deepEqual(shape(v), [['E', ['k1']]])
  assert.deepEqual(ids(v.beads), ['k1'])
})

test('a labelled epic that is done stays hidden under Hide done', () => {
  const list = [lab('E', 'closed', ['ui'], { issue_type: 'epic' })]
  assert.deepEqual(model.viewOf(list, undefined, { hideDone: true, labels: ['ui'] }).epics, [])
})

test('the labels on offer are those beads carry, sorted', () => {
  assert.deepEqual(model.labelsIn([lab('a', 'open', ['b', 'a']), lab('c', 'open', ['a']), mk('d', 'open')]), ['a', 'b'])
})

test('a saved single label is read as a selection of one', () => {
  assert.deepEqual(model.readPrefs(null, 'ui'), { hideDone: false, labels: ['ui'] })
  assert.deepEqual(model.readPrefs({ hideDone: true, labels: ['a'] }, 'ui'), { hideDone: true, labels: ['a', 'ui'] })
  assert.deepEqual(model.readPrefs({ labels: ['a', 'a', 7, model.NO_LABEL] }), { hideDone: false, labels: ['a', model.NO_LABEL] })
  assert.deepEqual(model.readPrefs({ labels: 'junk' }), { hideDone: false, labels: [] })
})

test('the effective selection is the chosen labels on offer; none on offer means All', () => {
  const list = [lab('a', 'open', ['ui']), lab('b', 'open', ['api'])]
  assert.deepEqual(model.effectiveLabels(['ui', 'gone'], list), ['ui'])
  assert.deepEqual(model.effectiveLabels(['gone'], list), [])
  assert.deepEqual(model.effectiveLabels([], list), [])
})

test('a chosen label only older beads carry is kept, yet not applied while none is on offer', () => {
  const list = [lab('a', 'open', ['ui']), mk('b', 'open')]
  const v = model.viewOf(list, undefined, { ...none, labels: ['old'] })
  assert.deepEqual(v.labels, [])
  assert.deepEqual(ids(v.beads), ['a', 'b'])
  const mixed = model.viewOf(list, undefined, { ...none, labels: ['old', 'ui'] })
  assert.deepEqual(mixed.labels, ['ui'])
  assert.deepEqual(ids(mixed.beads), ['a'])
})

test('each epic carries its unfiltered progress, loaded done and total', () => {
  const list = [
    mk('E', 'open', { issue_type: 'epic' }),
    lab('k1', 'open', ['ui'], { parent: 'E' }),
    lab('k2', 'closed', ['ui'], { parent: 'E' }),
    mk('k3', 'open', { parent: 'E' })
  ]
  const v = model.viewOf(list, undefined, { hideDone: true, labels: ['ui'] })
  assert.deepEqual(ids(v.epics[0].children), ['k1'])
  assert.deepEqual(v.epics[0].loaded, { done: 1, total: 3 })
  assert.deepEqual(model.viewOf(list, undefined, none).epics[0].loaded, { done: 1, total: 3 })
})

test('preferences are the same when Hide done and the labels in order agree', () => {
  assert.equal(model.samePrefs({ hideDone: true, labels: ['a', 'b'] }, { hideDone: true, labels: ['a', 'b'] }), true)
  assert.equal(model.samePrefs({ hideDone: true, labels: ['a'] }, { hideDone: false, labels: ['a'] }), false)
  assert.equal(model.samePrefs({ hideDone: false, labels: ['a', 'b'] }, { hideDone: false, labels: ['a'] }), false)
  assert.equal(model.samePrefs({ hideDone: false, labels: ['a\nb'] }, { hideDone: false, labels: ['a', 'b'] }), false)
})

test('No label keeps the beads with no labels, alongside any chosen label', () => {
  const list = [lab('a', 'open', ['ui']), lab('b', 'open', ['api']), mk('c', 'open'), lab('d', 'open', [])]
  assert.deepEqual(ids(model.viewOf(list, undefined, { ...none, labels: [model.NO_LABEL] }).beads), ['c', 'd'])
  assert.deepEqual(ids(model.viewOf(list, undefined, { ...none, labels: [model.NO_LABEL, 'ui'] }).beads), ['a', 'c', 'd'])
})

test('No label is on offer whenever some bead has a label; with none, it means All', () => {
  assert.deepEqual(model.effectiveLabels([model.NO_LABEL], [lab('a', 'open', ['ui']), mk('b', 'open')]), [model.NO_LABEL])
  const bare = [mk('a', 'open'), mk('b', 'open')]
  assert.deepEqual(model.effectiveLabels([model.NO_LABEL], bare), [])
  assert.deepEqual(ids(model.viewOf(bare, undefined, { ...none, labels: [model.NO_LABEL] }).beads), ['a', 'b'])
})

test('No label on epics: an unlabelled epic lists every child, a labelled one only its unlabelled children', () => {
  const list = [
    mk('E', 'open', { issue_type: 'epic' }),
    lab('k1', 'open', ['ui'], { parent: 'E' }),
    mk('k2', 'open', { parent: 'E' }),
    lab('F', 'open', ['ui'], { issue_type: 'epic' }),
    lab('k3', 'open', ['ui'], { parent: 'F' }),
    mk('k4', 'open', { parent: 'F' }),
    lab('G', 'open', ['ui'], { issue_type: 'epic' }),
    lab('k5', 'open', ['ui'], { parent: 'G' })
  ]
  const v = model.viewOf(list, undefined, { ...none, labels: [model.NO_LABEL] })
  assert.deepEqual(shape(v), [['E', ['k1', 'k2']], ['F', ['k4']]])
})
