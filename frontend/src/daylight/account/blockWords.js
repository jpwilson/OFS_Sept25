// The words for asking again, muting and blocking (the follow contract, 29 November 2026,
// "Screens and words"). Every screen takes its lines from here, word for word. Pure: no React,
// no browser globals, so blockWords.test.js runs under node --test.
//
// `f` is the person's first name, as each page already derives it.
// Nothing here may tell the person on the other end that they were muted or blocked: these
// lines are only ever shown to the person who muted or blocked.

export const MAX_FOLLOW_ASKS = 5

export const W = {
  // the request card
  askedAgain: 'Asked again to follow you',
  mutedChip: 'Muted',
  moreFor: (f) => `More for ${f}'s request`,
  mute: (f) => `Mute ${f}`,
  muteNote: 'No bell or email for their requests. Their stories leave your feed.',
  unmute: (f) => `Unmute ${f}`,
  block: (f) => `Block ${f}`,
  blockNote: "They can't follow you or ask again. They aren't told.",
  declined: (f) => `You said not now. If ${f} asks again, it shows here.`,
  muted: (f) => `Muted. No bell or email for ${f}'s requests, and their stories leave your feed.`,
  undo: 'Undo',
  // "Settings" is a link to /settings#muted
  blocked: (f) => ({ before: `Blocked. ${f} can't ask to follow you now. You can undo this in `, link: 'Settings', after: '.' }),
  settingsLink: '/settings#muted',

  // the block dialog (request card and profile)
  blockTitle: (f) => `Block ${f}?`,
  blockBody: (f) => `${f} won't be able to follow you or ask again, and you'll stop following each other. We won't tell them. You can unblock in Settings.`,
  notNow: 'Not now',
  blockYes: 'Block',

  // the unblock dialog (profile and Settings)
  unblockTitle: (f) => `Unblock ${f}?`,
  unblockBody: (f) => `${f} can ask to follow you again. Nothing else comes back: you'd each need to follow again.`,
  unblockYes: 'Unblock',
  unblocked: (f) => `Unblocked ${f}. They're still muted.`,

  // the More menu on someone else's profile (Mute or Unmute, Block or Unblock)
  moreProfile: (f) => `More for ${f}`,
  unblockMenu: (f) => `Unblock ${f}`,
  // the profile's toasts after a mute or a block from that menu: the card's lines, said once.
  // (The contract gives no toast for an unmute; this one says only what happened.)
  unmuted: (f) => `Unmuted ${f}.`,

  // the asker's view of a profile
  askAgain: 'Ask again',
  askAgainBody: (f, n) => `${f} hasn't accepted your last request. You can ask ${n} more ${n === 1 ? 'time' : 'times'}.`,
  askedOutBody: (f) => `You've asked to follow ${f} as many times as you can.`,
  blockedButton: 'Blocked',
  blockedBody: (f) => `You blocked ${f}.`,

  // Settings
  section: 'Muted and blocked',
  sectionNote: "Muting keeps someone's stories out of your feed and their requests out of your bell and email. Blocking also stops them following you or asking to. Nobody is told.",
  noteBlocked: 'Blocked',
  noteMuted: 'Muted',
  unmuteButton: 'Unmute',
  unblockButton: 'Unblock',
  nobody: 'Nobody is muted or blocked.',
  loadError: 'Your muted and blocked people did not load.',
  rowError: "That didn't save. Try again.",
}

/** The request card's line: "Asked again to follow you" from the second ask on, else null (today's line). */
export function requestLine(row) {
  return Number(row?.ask_number) >= 2 ? W.askedAgain : null
}

/** What a failed mute, block or unblock says: the server's own detail (a 503 from block), else the card's line. */
export function failLine(e, fallback = 'That did not go through. Try again in a moment.') {
  const msg = e?.message
  return msg && !/^Request failed/.test(msg) ? msg : fallback
}

/**
 * Settings' one list from GET /users/me/muted and GET /users/me/blocked: blocked people first
 * (newest first, as the server sends them), then everyone muted who is not blocked. A blocked
 * person is listed once, as Blocked. -> [{id, username, name, avatar_url, blocked}]
 */
export function mutedAndBlocked(muted, blocked) {
  const b = Array.isArray(blocked) ? blocked : []
  const m = Array.isArray(muted) ? muted : []
  const seen = new Set()
  const row = (p, isBlocked) => ({ id: p.id, username: p.username, name: p.full_name || p.username, avatar_url: p.avatar_url || null, blocked: isBlocked })
  const out = []
  const add = (p, isBlocked) => {
    if (!p || seen.has(p.id)) return
    seen.add(p.id)
    out.push(row(p, isBlocked))
  }
  b.forEach((p) => add(p, true))
  m.forEach((p) => add(p, false))
  return out
}
