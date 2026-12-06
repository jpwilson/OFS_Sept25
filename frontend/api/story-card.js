// A story's own preview card, for link crawlers only.
//
// Two rules at the top of vercel.json send a link crawler's request for
// /event/<key> or /share/<key> here (people never match them and get the app).
// This asks the server for the card and passes it through only when it is a
// well-formed card; in every other case it answers with the generic site card.
// It always answers 200: a crawler never gets an error.
//
// Kept deliberately small: no dependencies, no imports, nothing from src/.
// Never log the key: a share token is a secret.

const SERVER = 'https://ofs-sept25.vercel.app'
const KEY = /^[A-Za-z0-9_-]{1,200}$/
const KINDS = new Set(['event', 'share'])
const LIMIT_MS = 3000
const MAX_BYTES = 32 * 1024
const MARKER = '<!-- ofs-link-preview -->'

const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'private, max-age=60',
  Vary: 'User-Agent',
  'X-Robots-Tag': 'noindex'
}

// The same values as the share tags in frontend/index.html
// (scripts/check-story-cards.mjs fails if they drift apart).
const GENERIC_CARD = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>Our Family Socials - Private Family Social Network</title>
<meta name="description" content="Our Family Socials is a private, ad-free social network where families share life events, photos, journey maps and stories. Free to view, Pro from $9/month."><meta name="robots" content="noindex">
<meta property="og:type" content="website"><meta property="og:site_name" content="Our Family Socials"><meta property="og:locale" content="en_US">
<meta property="og:url" content="https://www.ourfamilysocials.com/"><meta property="og:title" content="Our Family Socials - Private Family Social Network">
<meta property="og:description" content="Our Family Socials is a private, ad-free social network where families share life events, photos, journey maps and stories. Free to view, Pro from $9/month."><meta property="og:image" content="https://www.ourfamilysocials.com/og-share.jpg">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Our Family Socials: an open family photo album with holiday photos from the beach, mountains and road trips">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:url" content="https://www.ourfamilysocials.com/"><meta name="twitter:title" content="Our Family Socials - Private Family Social Network">
<meta name="twitter:description" content="Our Family Socials is a private, ad-free social network where families share life events, photos, journey maps and stories. Free to view, Pro from $9/month."><meta name="twitter:image" content="https://www.ourfamilysocials.com/og-share.jpg">
<meta name="twitter:image:alt" content="Our Family Socials: an open family photo album with holiday photos from the beach, mountains and road trips">
</head><body><h1>Our Family Socials - Private Family Social Network</h1><p>Our Family Socials is a private, ad-free social network where families share life events, photos, journey maps and stories. Free to view, Pro from $9/month.</p><a href="https://www.ourfamilysocials.com/">Open Our Family Socials</a></body></html>`

const answer = (body) => new Response(body, { status: 200, headers: HEADERS })

/**
 * kind and key. The story's own address wins when the function is given it
 * (/event/<key> or /share/<key>), so a link's query string can never choose the card.
 * Otherwise they come from the rewrite's query string, and only when each is given once.
 */
function addressOf(request) {
  const url = new URL(request.url, 'https://www.ourfamilysocials.com')
  const m = url.pathname.match(/^\/(event|share)\/([^/]+)\/?$/)
  if (m) return { kind: m[1], key: m[2] }
  const kinds = url.searchParams.getAll('kind')
  const keys = url.searchParams.getAll('key')
  if (kinds.length !== 1 || keys.length !== 1) return { kind: null, key: null }
  return { kind: kinds[0], key: keys[0] }
}

/** The body as bytes, or null once it passes MAX_BYTES. */
async function readCapped(body) {
  if (!body) return null
  const reader = body.getReader()
  const parts = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size >= MAX_BYTES) {
      reader.cancel().catch(() => {})
      return null
    }
    parts.push(value)
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const p of parts) {
    bytes.set(p, at)
    at += p.byteLength
  }
  return bytes
}

/** The server's card as bytes, or null for anything that is not a well-formed card. */
async function fetchCard(kind, key, signal) {
  const origin = process.env.OFS_API_ORIGIN || SERVER
  const res = await fetch(`${origin}/api/v1/preview/${kind}/${encodeURIComponent(key)}`, {
    headers: { Accept: 'text/html' },
    signal
  })
  const type = (res.headers.get('content-type') || '').toLowerCase()
  if (res.status !== 200 || !type.startsWith('text/html')) {
    res.body?.cancel().catch(() => {})
    return null
  }
  const bytes = await readCapped(res.body)
  if (!bytes) return null
  const text = new TextDecoder().decode(bytes)
  return text.startsWith(MARKER) ? bytes : null
}

export async function GET(request) {
  let timer
  try {
    const { kind, key } = addressOf(request)
    if (!KINDS.has(kind) || !KEY.test(key || '')) return answer(GENERIC_CARD)

    const controller = new AbortController()
    const late = new Promise((resolve) => {
      timer = setTimeout(() => {
        controller.abort()
        resolve(null)
      }, LIMIT_MS)
    })
    const card = await Promise.race([fetchCard(kind, key, controller.signal), late])
    return answer(card || GENERIC_CARD)
  } catch (e) {
    console.error(`story-card: generic card after ${e?.name || 'error'}`)
    return answer(GENERIC_CARD)
  } finally {
    clearTimeout(timer)
  }
}

export async function HEAD() {
  return new Response(null, { status: 200, headers: HEADERS })
}
