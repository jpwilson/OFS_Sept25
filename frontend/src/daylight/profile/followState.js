// Where the member stands with someone else's profile, from GET /users/{username}/is-following,
// and what the profile says about it (the follow contract, 29 November 2026, "Profile" 1-4).
// Pure: followState.test.js runs it under node --test.
//
//   followState(answer) -> {status, asksLeft}
//     status: 'blocked'    you blocked them (answer.blocked)
//             'accepted'   you follow them
//             'pending'    your request is waiting
//             'asked-out'  no asks left (asks_left === 0), not pending or accepted
//             'ask-again'  they declined, and asks are left
//             'declined'   they declined, and the server does not say how many asks are left
//                          (an older server, or the tables not there yet): today's profile
//             null         nothing between you
//   followWords(status, first, asksLeft) -> {button, body, action}
//     button: the header button's words (null: none); body: the empty state's line;
//     action: the empty state's button (null: none)
// A server that sends none of the new fields (asks_left, blocked) gets exactly today's states.
import { W } from '../account/blockWords.js'

export function followState(answer) {
  const a = answer || {}
  const asksLeft = Number.isInteger(a.asks_left) ? a.asks_left : null
  if (a.blocked === true) return { status: 'blocked', asksLeft }
  if (a.is_following) return { status: 'accepted', asksLeft }
  if (a.status === 'pending') return { status: 'pending', asksLeft }
  if (asksLeft === 0) return { status: 'asked-out', asksLeft }
  if (a.status === 'rejected') return { status: asksLeft > 0 ? 'ask-again' : 'declined', asksLeft }
  return { status: null, asksLeft }
}

const REQUEST = 'Request to follow'

export function followWords(status, first, asksLeft) {
  switch (status) {
    case 'accepted':
      return { button: 'Following', body: null, action: null }
    case 'pending':
      return { button: 'Requested', body: `Your request is with ${first}. When they accept, their stories for followers open for you.`, action: null }
    case 'declined':
      return { button: 'Requested', body: `You have already asked to follow ${first}.`, action: null }
    case 'ask-again':
      return { button: W.askAgain, body: W.askAgainBody(first, asksLeft), action: W.askAgain }
    case 'asked-out':
      return { button: null, body: W.askedOutBody(first), action: null }
    case 'blocked':
      return { button: W.blockedButton, body: W.blockedBody(first), action: W.unblockYes }
    default:
      return { button: REQUEST, body: `Ask to follow and ${first} decides. Each story still opens only for the audience ${first} picks.`, action: REQUEST }
  }
}
