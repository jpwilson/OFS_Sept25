// Proves the story preview cards are wired safely. Run any time (no build needed):
//   npm run cards:check
//
// 1. vercel.json: the two link-crawler rules come before every other /event/ and
//    /share/ rule, and send only to api/story-card.
// 2. Their user-agent regex, tried anchored and unanchored, matches each link
//    crawler and matches no person's browser (in-app browsers included) and no
//    search engine. Tried case-insensitively too, in case Vercel matches that way.
// 3. The generic card in api/story-card.js carries index.html's share tags.
// 4. The handler, with a stubbed fetch: a good card passes through; anything
//    else gives the generic card, always 200 with the same headers.
// 5. The handler with real fetch against a local stand-in server (127.0.0.1
//    only): a card, a 404, and a server that never answers (timed).
// 6. robots.txt: the link-crawler group allows /event/ and /share/, and every
//    other group still disallows them.
//
// It never calls the live site or the live server: any fetch to another host throws.
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const FRONTEND = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (rel) => readFileSync(join(FRONTEND, rel), 'utf-8')

let failures = 0
let passes = 0
const check = (ok, msg) => {
  if (ok) passes++
  else {
    failures++
    console.error(`  FAIL  ${msg}`)
  }
}

// ------------------------------------------------------------------ 1. rules
const CRAWLER_RE = '.*(facebookexternalhit|Facebot|Twitterbot|Slackbot|LinkedInBot|Discordbot|TelegramBot|WhatsApp/).*'
const { rewrites = [] } = JSON.parse(read('vercel.json'))
const isCardPath = (s) => /^\/(event|share)\//.test(s)
const cardRules = rewrites.filter((r) => r.has)
check(cardRules.length === 2, `expected exactly 2 rules with "has", found ${cardRules.length}`)
const expected = [
  { source: '/event/:id', destination: '/api/story-card?kind=event&key=:id' },
  { source: '/share/:token', destination: '/api/story-card?kind=share&key=:token' }
]
for (const [i, want] of expected.entries()) {
  const r = rewrites[i] || {}
  check(r.source === want.source && r.destination === want.destination, `rewrites[${i}] should be ${want.source} -> ${want.destination}`)
  const has = r.has || []
  check(
    has.length === 1 && has[0].type === 'header' && has[0].key === 'user-agent' && has[0].value === CRAWLER_RE,
    `rewrites[${i}] must have exactly one user-agent header condition with the agreed regex`
  )
}
const firstPlain = rewrites.findIndex((r) => !r.has && isCardPath(r.source))
const lastCrawler = rewrites.reduce((at, r, i) => (r.has ? i : at), -1)
check(firstPlain > lastCrawler, 'both crawler rules must come before every other /event/ and /share/ rule')
check(rewrites.some((r) => !r.has && r.source === '/event/:id' && r.destination === '/'), 'people keep /event/:id -> /')
check(rewrites.some((r) => !r.has && r.source === '/share/:token' && r.destination === '/'), 'people keep /share/:token -> /')
check(cardRules.every((r) => isCardPath(r.source)), 'crawler rules cover only /event/ and /share/')

// ------------------------------------------------------------- 2. user agents
const MATCH = {
  'Messages on iPhone':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_11_1) AppleWebKit/601.2.4 (KHTML, like Gecko) Version/9.0.1 Safari/601.2.4 facebookexternalhit/1.1 Facebot Twitterbot/1.0',
  Facebook: 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Facebook (Facebot)': 'Facebot',
  WhatsApp: 'WhatsApp/2.23.20.0 A',
  'WhatsApp (iPhone)': 'WhatsApp/2.24.10.78 i',
  Signal: 'WhatsApp/2',
  X: 'Twitterbot/1.0',
  Slack: 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)',
  'Slack (imgproxy)': 'Slackbot 1.0 (+https://api.slack.com/robots)',
  Discord: 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
  LinkedIn: 'LinkedInBot/1.0 (compatible; Mozilla/5.0; Apache-HttpClient +http://www.linkedin.com)',
  Telegram: 'TelegramBot (like TwitterBot)'
}
const NO_MATCH = {
  'iPhone Safari':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  'desktop Chrome':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Android Chrome':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36',
  'desktop Firefox': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  'Facebook in-app (iPhone)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.98;FBBV/623214562;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/5;FBRV/624906473]',
  'Facebook in-app (Android)':
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/490.0.0.48.106;]',
  'Messenger in-app (iPhone)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/470.0.0.37.106;FBBV/622871339;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBCR/;FBID/phone;FBLC/en_US;FBOP/5]',
  'Instagram in-app (iPhone)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 345.0.0.32.97 (iPhone15,2; iOS 17_5; en_US; en; scale=3.00; 1179x2556; 631218025)',
  'Instagram in-app (Android)':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 Instagram 355.0.0.39.109 Android (34/14; 420dpi; 1080x2400; Google/google; Pixel 8; shiba; shiba; en_US; 653015201)',
  'LinkedIn in-app (iPhone)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [LinkedInApp]/9.30.1234',
  'LinkedIn in-app (Android)':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 [LinkedInApp]/4.1.1000',
  'X in-app (iPhone)':
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone/10.50',
  'Slack desktop':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Slack/4.41.105 Chrome/130.0.6723.137 Electron/33.2.1 Safari/537.36 Sonic Slack_SSB/4.41.105',
  'Discord desktop':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) discord/0.0.327 Chrome/128.0.6613.186 Electron/32.2.7 Safari/537.36',
  'Telegram in-app (Android)':
    'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 Telegram-Android/11.5.3 (Google Pixel 8; Android 14; SDK 34; AVERAGE)',
  Googlebot: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  'Googlebot (smartphone)':
    'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  bingbot: 'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
  Applebot:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.1.1 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)',
  'empty user-agent': ''
}
const value = cardRules[0]?.has?.[0]?.value ?? CRAWLER_RE
const forms = {
  unanchored: new RegExp(value),
  anchored: new RegExp(`^(?:${value})$`)
}
const insensitive = { unanchored: new RegExp(value, 'i'), anchored: new RegExp(`^(?:${value})$`, 'i') }
for (const [who, ua] of Object.entries(MATCH)) {
  for (const [form, re] of Object.entries(forms)) check(re.test(ua), `${who} must match (${form}): ${ua}`)
}
for (const [who, ua] of Object.entries(NO_MATCH)) {
  for (const [form, re] of Object.entries(forms)) check(!re.test(ua), `${who} must not match (${form}): ${ua}`)
  for (const [form, re] of Object.entries(insensitive)) check(!re.test(ua), `${who} must not match (${form}, case-insensitive): ${ua}`)
}

// -------------------------------------------------- 3. generic card vs index.html
function shareTags(html) {
  const tags = new Map()
  for (const m of html.matchAll(/<meta\s+(?:property|name)="((?:og|twitter):[^"]+)"\s+content="([^"]*)"/g)) {
    check(!tags.has(m[1]) || tags.get(m[1]) === m[2], `duplicate ${m[1]} with different values`)
    tags.set(m[1], m[2])
  }
  tags.set('<title>', html.match(/<title>([^<]*)<\/title>/)?.[1])
  tags.set('description', html.match(/<meta\s+name="description"\s+content="([^"]*)"/)?.[1])
  return tags
}
const indexHtml = read('index.html')
const seoBlock = indexHtml.match(/<!-- SEO:START[\s\S]*?<!-- SEO:END -->/)?.[0] || ''
check(seoBlock, 'index.html has its SEO:START/SEO:END block')
const indexTags = shareTags(seoBlock)

// Never let the handler reach a real host from this script.
const realFetch = globalThis.fetch
let fetchImpl = null
let fetchCalls = 0
globalThis.fetch = (url, init) => {
  fetchCalls++
  if (fetchImpl) return fetchImpl(String(url), init)
  if (!String(url).startsWith('http://127.0.0.1:')) throw new Error('check-story-cards: refused a non-local fetch')
  return realFetch(url, init)
}
delete process.env.OFS_API_ORIGIN
const { GET, HEAD } = await import(pathToFileURL(join(FRONTEND, 'api/story-card.js')).href)

const generic = await (await GET(new Request('https://www.ourfamilysocials.com/api/story-card?kind=nope&key=x'))).text()
const cardTags = shareTags(generic)
for (const [k, v] of indexTags) check(cardTags.get(k) === v, `generic card ${k} is "${cardTags.get(k)}", index.html has "${v}"`)
for (const k of cardTags.keys()) check(indexTags.has(k), `generic card has ${k}, which index.html does not`)
check(cardTags.get('og:url') === 'https://www.ourfamilysocials.com/', 'generic card og:url is the home page')
check(indexTags.has('og:image') && indexTags.has('og:title') && indexTags.has('twitter:card'), 'index.html share tags were found')
check(!/<script/i.test(generic), 'generic card has no script')

// ---------------------------------------------------------- 4. handler, stubbed
const MARK = '<!-- ofs-link-preview -->'
const GOOD = `${MARK}<!doctype html><html><head><title>A trip · Our Family Socials</title></head><body><h1>A trip</h1></body></html>`
const html = (body, status = 200, type = 'text/html; charset=utf-8') => () =>
  Promise.resolve(new Response(body, { status, headers: { 'Content-Type': type } }))
const WANT_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'private, max-age=60',
  vary: 'User-Agent',
  'x-robots-tag': 'noindex'
}
function headersOk(res, what) {
  check(res.status === 200, `${what}: status ${res.status}, expected 200`)
  for (const [k, v] of Object.entries(WANT_HEADERS)) check(res.headers.get(k) === v, `${what}: ${k} is "${res.headers.get(k)}"`)
}
const call = async (path, impl, method = 'GET') => {
  fetchImpl = impl
  fetchCalls = 0
  const req = new Request(`https://www.ourfamilysocials.com${path}`, {
    method,
    headers: { 'user-agent': 'facebookexternalhit/1.1', cookie: 'sb-x-auth-token=secret' }
  })
  const started = Date.now()
  const res = await (method === 'HEAD' ? HEAD(req) : GET(req))
  const body = await res.text()
  return { res, body, ms: Date.now() - started, calls: fetchCalls }
}

let seen = null
const good = await call('/api/story-card?kind=event&key=a-trip', (url, init) => {
  seen = { url, init }
  return html(GOOD)()
})
headersOk(good.res, 'good card')
check(good.body === GOOD, 'good card passes through untouched')
check(seen?.url === 'https://ofs-sept25.vercel.app/api/v1/preview/event/a-trip', `server address is ${seen?.url}`)
const sent = new Headers(seen?.init?.headers || {})
check(!sent.has('cookie') && !sent.has('user-agent') && !sent.has('authorization'), 'no cookie, user-agent or authorization sent to the server')
check(seen?.init?.signal instanceof AbortSignal, 'the server call carries an abort signal')

const share = await call('/api/story-card?kind=share&key=Ab_-9', (url) => {
  seen = { url }
  return html(GOOD)()
})
check(share.body === GOOD && seen.url.endsWith('/api/v1/preview/share/Ab_-9'), 'share card passes through')

const fromPath = await call('/event/123', (url) => {
  seen = { url }
  return html(GOOD)()
})
check(fromPath.body === GOOD && seen.url.endsWith('/api/v1/preview/event/123'), 'kind and key are read from the path when the query has none')

// a story link's own query string must never choose the card
const pathWins = await call('/event/a-trip?kind=share&key=someone-elses-token', (url) => {
  seen = { url }
  return html(GOOD)()
})
check(pathWins.body === GOOD && seen.url.endsWith('/api/v1/preview/event/a-trip'), `the address wins over its query string (asked the server for ${seen.url})`)

process.env.OFS_API_ORIGIN = 'https://api.example.test'
await call('/api/story-card?kind=event&key=x', (url) => {
  seen = { url }
  return html(GOOD)()
})
check(seen.url === 'https://api.example.test/api/v1/preview/event/x', 'OFS_API_ORIGIN overrides the server')
delete process.env.OFS_API_ORIGIN

const hang = (url, init) =>
  new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
const deaf = () => new Promise(() => {}) // ignores the abort signal entirely
const slowBody = () =>
  Promise.resolve(new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(MARK)) } }), { status: 200, headers: { 'Content-Type': 'text/html' } }))

const generics = {
  404: html('Not found', 404, 'text/plain; charset=utf-8'),
  '404 with html': html(GOOD, 404),
  503: html('Service unavailable', 503),
  'a throw': () => Promise.reject(new TypeError('fetch failed')),
  'a synchronous throw': () => {
    throw new Error('boom')
  },
  'an oversized body': html(MARK + 'x'.repeat(32 * 1024)),
  'a non-HTML answer': html(GOOD, 200, 'application/json'),
  'no content type': () => Promise.resolve(new Response(GOOD, { status: 200, headers: {} })),
  'a body without the marker': html('<!doctype html><html><head><title>x</title></head></html>'),
  'the marker not at the start': html(' ' + GOOD),
  'an empty body': html(''),
  'a redirect status': html(GOOD, 302)
}
for (const [what, impl] of Object.entries(generics)) {
  const r = await call('/api/story-card?kind=event&key=a-trip', impl)
  headersOk(r.res, what)
  check(r.body === generic, `${what} gives the generic card`)
}
const atLimit = await call('/api/story-card?kind=event&key=a-trip', html(MARK + 'x'.repeat(32 * 1024 - MARK.length - 1)))
check(atLimit.body !== generic, 'a card just under 32 KB passes')

const slow = await Promise.all([
  call('/api/story-card?kind=event&key=a-trip', hang),
  call('/api/story-card?kind=event&key=a-trip', deaf),
  call('/api/story-card?kind=event&key=a-trip', slowBody)
])
for (const [i, what] of ['a hang that honours abort', 'a hang that ignores abort', 'a body that never ends'].entries()) {
  headersOk(slow[i].res, what)
  check(slow[i].body === generic, `${what} gives the generic card`)
  check(slow[i].ms >= 2900 && slow[i].ms < 4000, `${what} answered in ${slow[i].ms} ms (limit 3000)`)
}

const bad = [
  '/api/story-card?kind=profile&key=abc',
  '/api/story-card?kind=event&key=a%2Fb',
  '/api/story-card?kind=event&key=..',
  '/api/story-card?kind=share&key=' + 'a'.repeat(201),
  '/api/story-card?kind=event&key=',
  '/api/story-card?kind=event',
  '/api/story-card',
  '/api/story-card?kind=event&key=a%20b',
  '/api/story-card?kind=event&key=%3Cscript%3E',
  '/event/a.b',
  '/profile/someone',
  // the rewrite gives each of kind and key once; a request that carries a second one is refused
  '/api/story-card?kind=event&key=a-trip&key=another-story',
  '/api/story-card?key=another-story&kind=event&key=a-trip',
  '/api/story-card?kind=event&kind=share&key=a-trip'
]
for (const path of bad) {
  const r = await call(path, () => {
    throw new Error('fetch must not be called')
  })
  headersOk(r.res, path)
  check(r.body === generic && r.calls === 0, `${path} gives the generic card without calling the server`)
}

const head = await call('/api/story-card?kind=event&key=a-trip', html(GOOD), 'HEAD')
headersOk(head.res, 'HEAD')
check(head.body === '' && head.res.body === null, 'HEAD has no body')

// --------------------------------------------- 5. real fetch, local stand-in server
fetchImpl = null
const server = createServer((req, res) => {
  if (req.url === '/api/v1/preview/event/good-one') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(GOOD)
  } else if (req.url === '/api/v1/preview/event/never') {
    // never answers
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Not found')
  }
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
process.env.OFS_API_ORIGIN = `http://127.0.0.1:${server.address().port}`
const local = {}
for (const key of ['good-one', 'missing', 'never']) {
  local[key] = await call(`/event/${key}`, null)
  headersOk(local[key].res, `local ${key}`)
}
delete process.env.OFS_API_ORIGIN
server.closeAllConnections()
server.close()
check(local['good-one'].body === GOOD, 'local stand-in: a card passes through')
check(local.missing.body === generic, 'local stand-in: 404 gives the generic card')
check(local.never.body === generic, 'local stand-in: no answer gives the generic card')
check(local.never.ms >= 2900 && local.never.ms < 4000, `local stand-in: no answer took ${local.never.ms} ms (limit 3000)`)
console.log(
  `  local stand-in: card ${local['good-one'].ms} ms (${local['good-one'].body === GOOD ? 'story card' : 'generic'}), ` +
    `404 ${local.missing.ms} ms (${local.missing.body === generic ? 'generic' : 'story card'}), ` +
    `no answer ${local.never.ms} ms (${local.never.body === generic ? 'generic' : 'story card'})`
)

// ------------------------------------------------------------------ 6. robots.txt
const robots = read('public/robots.txt')
const groups = robots
  .split(/\n\s*\n/)
  .map((block) => block.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')))
  .filter((lines) => lines.some((l) => l.startsWith('User-agent:')))
  .map((lines) => ({
    agents: lines.filter((l) => l.startsWith('User-agent:')).map((l) => l.slice(11).trim()),
    allow: lines.filter((l) => l.startsWith('Allow:')).map((l) => l.slice(6).trim()),
    disallow: lines.filter((l) => l.startsWith('Disallow:')).map((l) => l.slice(9).trim())
  }))
const LINK_CRAWLERS = ['facebookexternalhit', 'Facebot', 'Twitterbot', 'Slackbot', 'Slackbot-LinkExpanding', 'LinkedInBot', 'Discordbot', 'TelegramBot', 'WhatsApp']
const linkGroup = groups.find((g) => g.agents.includes('facebookexternalhit'))
const star = groups.find((g) => g.agents.includes('*'))
check(linkGroup, 'robots.txt has the link-crawler group')
if (linkGroup && star) {
  check(LINK_CRAWLERS.every((a) => linkGroup.agents.includes(a)) && linkGroup.agents.length === LINK_CRAWLERS.length, 'link-crawler group names exactly the nine crawlers')
  check(LINK_CRAWLERS.every((a) => groups.filter((g) => g.agents.includes(a)).length === 1), 'each link crawler appears in one group only')
  check(linkGroup.allow.includes('/event/') && linkGroup.allow.includes('/share/'), 'link crawlers may fetch /event/ and /share/')
  check(!linkGroup.disallow.includes('/event/') && !linkGroup.disallow.includes('/share/'), 'link crawlers are not disallowed /event/ or /share/')
  const others = star.disallow.filter((p) => p !== '/event/' && p !== '/share/')
  check(others.every((p) => linkGroup.disallow.includes(p)) && linkGroup.disallow.length === others.length, 'link crawlers keep every other disallowed path')
}
for (const g of groups.filter((g) => g !== linkGroup)) {
  check(g.disallow.includes('/event/') && g.disallow.includes('/share/'), `robots.txt group ${g.agents.join(', ')} still disallows /event/ and /share/`)
  check(!g.agents.some((a) => LINK_CRAWLERS.includes(a)), `robots.txt group ${g.agents.join(', ')} does not name a link crawler`)
}
check(groups.length >= 18, `robots.txt has ${groups.length} groups`)

// ------------------------------------------------------------------ report
globalThis.fetch = realFetch
console.log(
  `  user agents: ${Object.keys(MATCH).length} crawlers match, ${Object.keys(NO_MATCH).length} browsers and search engines do not`
)
if (failures) {
  console.error(`\n${failures} story-card check(s) failed (${passes} passed).`)
  process.exit(1)
}
console.log(`PASS: all ${passes} story-card checks passed.`)
