// Shared by capture.mjs, check-overlap.mjs and walk.mjs (owner: F0 / integration).
//
// Scene files: every scripts/daylight/scenes/*.mjs exports a default array of scenes in the
// shape check-overlap.mjs documents (name, path, prep, ...), plus, optionally, ME: account
// overrides a scene can name with `me`. Each batch adds its own file, so no two batches edit
// the same list. A scene may also carry `fail`: API routes that answer 500 while the scene
// runs, for this page only ('/stripe/payment-history', or 'PUT /users/me/notification-preferences'
// for one method), so an error state can be swept side by side with other viewports.
//
// --scheme light|dark: Playwright's colorScheme, and localStorage['ofs.theme'] set before
// any page script runs (docs/app plan A section 3). It has no visible effect until the dark
// core reads ofs.theme.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const SCENES_DIR = path.join(HERE, 'scenes')
export const THEME_KEY = 'ofs.theme'

/** Every scene in scenes/*.mjs, in file order, each tagged with its file. Throws on a repeated name. */
export async function loadSceneFiles(taken = []) {
  const names = new Set(taken)
  const scenes = []
  const me = {}
  const files = fs.existsSync(SCENES_DIR) ? fs.readdirSync(SCENES_DIR).filter((f) => f.endsWith('.mjs')).sort() : []
  for (const f of files) {
    const mod = await import(pathToFileURL(path.join(SCENES_DIR, f)).href)
    for (const s of mod.default || []) {
      if (!s?.name || !s.path) throw new Error(`scenes/${f}: every scene needs a name and a path`)
      if (names.has(s.name)) throw new Error(`scenes/${f}: the scene name "${s.name}" is already taken`)
      names.add(s.name)
      scenes.push({ ...s, file: `scenes/${f}` })
    }
    Object.assign(me, mod.ME || {})
  }
  return { scenes, me, files }
}

/** --scheme: null (leave the browser as it is), 'light' or 'dark'. */
export function readScheme(v) {
  if (v == null) return null
  if (v === 'light' || v === 'dark') return v
  throw new Error(`--scheme takes light or dark, not ${v}`)
}

/** Options for browser.newContext() under this scheme. */
export const schemeContext = (scheme) => (scheme ? { colorScheme: scheme } : {})

/** Sets ofs.theme before every page load in this context. */
export async function useScheme(ctx, scheme) {
  if (!scheme) return
  await ctx.addInitScript(([k, v]) => {
    try {
      localStorage.setItem(k, v)
    } catch {}
  }, [THEME_KEY, scheme])
}

/** Puts ofs.theme back after a scene cleared localStorage (signed-out scenes do). */
export async function reapplyScheme(page, scheme) {
  if (!scheme) return
  await page.evaluate(([k, v]) => {
    try {
      localStorage.setItem(k, v)
    } catch {}
  }, [THEME_KEY, scheme]).catch(() => {})
}

/**
 * A scene's `fail` list, as page routes answering 500. Returns a function that removes them.
 * Entries: '/path' (any method) or 'METHOD /path'; the path is after /api/v1, query ignored.
 */
export async function failRoutes(page, fail) {
  const list = [].concat(fail || [])
  if (!list.length) return async () => {}
  const wanted = list.map((e) => {
    const [a, b] = String(e).trim().split(/\s+/)
    return b ? { method: a.toUpperCase(), path: b } : { method: null, path: a }
  })
  const handler = (route) => {
    const req = route.request()
    const p = new URL(req.url()).pathname.replace(/^\/api\/v1/, '')
    const hit = wanted.some((w) => w.path === p && (!w.method || w.method === req.method()))
    if (!hit) return route.fallback()
    return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'Failed on purpose (scene fail)' }) })
  }
  await page.route('**/api/v1/**', handler)
  return () => page.unroute('**/api/v1/**', handler)
}
