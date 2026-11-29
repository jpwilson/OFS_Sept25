// The one place that mutes, unmutes, blocks and unblocks someone (the follow contract,
// 29 November 2026). Used by the request card, the profile and Settings.
//   POST|DELETE /users/{id}/mute     POST|DELETE /users/{id}/block
// Each throws the server's HttpError (a 503 from block carries its own detail; show it with
// failLine in blockWords.js). After a change that went through, the muted list every page
// shares (lib/data.js people) and the bell's count (lib/bell.js) are asked once more, so the
// feed, the lists and the bell are right without a reload. No polling is added.
import { apiFetch } from '../lib/http.js'
import { refreshPeople } from '../lib/data.js'
import { refreshBell } from '../lib/bell.js'

const settle = () => {
  refreshPeople()
  refreshBell()
}
const call = (id, what, method) => apiFetch(`/users/${encodeURIComponent(id)}/${what}`, { method }).then((res) => (settle(), res))

export const mute = (id) => call(id, 'mute', 'POST')
export const unmute = (id) => call(id, 'mute', 'DELETE')
export const block = (id) => call(id, 'block', 'POST')
export const unblock = (id) => call(id, 'block', 'DELETE')
