// The Label filter chip: tick several labels, kept in the workspace's shared preferences. The full-screen filter bar and the side panel's tab row both draw it.
import { labelsIn } from '../src/model.ts'
import { beads } from './data.ts'
import { anchorOf, glyph, html } from './dom.ts'
import { ICON } from './glyphs.ts'
import { isOpen, openMenu } from './menu.ts'
import type { MenuItem } from './menu.ts'
import { render } from './render.ts'
import { setPrefs, state, t } from './state.ts'
import { resetShown } from './views/list.ts'

/** Changes the selection, and every list starts again from its first page. */
function choose(labels: string[]) {
  setPrefs({ labels })
  resetShown()
  render({ top: true })
}

/** "All", which clears the selection, then each label with a check while it is chosen. */
function items(labels: string[]): MenuItem[] {
  const chosen = state.prefs.labels
  return [
    { label: t().all, check: chosen.length === 0, run: () => choose([]) },
    'sep',
    ...labels.map((l) => ({ label: l, check: chosen.includes(l), run: () => choose(chosen.includes(l) ? chosen.filter((c) => c !== l) : [...chosen, l]) }))
  ]
}

/** The chip: the label's name when one is chosen, a count when several; a × clears them. Nothing while no bead carries a label. */
export function labelChip() {
  const m = t()
  const labels = labelsIn(beads())
  const chosen = state.prefs.labels
  if (!labels.length && !chosen.length) return null
  const value = chosen.length === 0 ? null : chosen.length === 1 ? chosen[0] : m.nLabels(chosen.length)
  return html`<span key="label" class=${`fchip${value === null ? '' : ' on'}`}>
    <button
      type="button"
      data-k="f:label"
      aria-haspopup="menu"
      aria-expanded=${String(isOpen('f:label'))}
      onClick=${(e: Event) => openMenu(anchorOf(e), items(labels), { search: labels.length > 8, stay: () => items(labels) })}
    >
      <span class="fname">${m.labels}</span>${value === null ? glyph(ICON.down, 'down') : html`<span class="fval">${value}</span>`}
    </button>
    ${value === null ? null : html`<button type="button" class="x" aria-label=${`${m.clear} ${m.labels}`} onClick=${() => choose([])} dangerouslySetInnerHTML=${{ __html: ICON.close }} />`}
  </span>`
}
