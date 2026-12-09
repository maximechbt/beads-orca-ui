// The Hide done checkbox, kept in the workspace's shared preferences. The full-screen filter bar and the side panel's tab row both draw it.
import { html } from './dom.ts'
import { render } from './render.ts'
import { setPrefs, state, t } from './state.ts'
import { resetShown } from './views/list.ts'

/** Changes Hide done, and every list starts again from its first page. */
function toggle(e: Event) {
  setPrefs({ hideDone: (e.currentTarget as HTMLInputElement).checked })
  resetShown()
  render()
}

/** The checkbox with its label. */
export const hideDoneBox = () => html`<label class="hide-done"><input type="checkbox" checked=${state.prefs.hideDone} onChange=${toggle} />${t().hideDone}</label>`
