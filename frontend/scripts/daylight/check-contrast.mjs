#!/usr/bin/env node
// Contrast of the token pairs, in both schemes (owner: dark core; plan A section 3, "Proving
// contrast", step 1). Text pairs need 4.5:1 in both schemes. Interface pairs (the strong line,
// the keyline, a wash used as a colour against the surface) need 3:1 in dark; light is the
// design as it shipped and stays as it is, so there they are printed, not judged (the light
// keyline is ink, 16:1; the light washes always sit inside an ink keyline). Colours with alpha
// are laid over their background first. LIGHT_AS_SHIPPED lists the light text pairs that were
// already under the line before the dark core, so a new one still fails. It also checks that tokens.css, tokens.js and docs/app/tokens.json say the same thing,
// and the classic variables' dark set in compat.css, so a value changed in one place only fails.
//   node scripts/daylight/check-contrast.mjs            exits 1 on any failure
//   node scripts/daylight/check-contrast.mjs --verbose  prints every pair, not just failures
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { schemeColors, WASH_NAMES, tokensJson } from '../../src/daylight/styles/tokens.js'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FRONTEND = path.resolve(HERE, '../..')
const STYLES = path.join(FRONTEND, 'src/daylight/styles')
const JSON_FILE = path.resolve(FRONTEND, '../docs/app/tokens.json')
const VERBOSE = process.argv.includes('--verbose')

// ---------------------------------------------------------------- colour maths (WCAG 2)
export function parseColor(s) {
  s = String(s).trim().toLowerCase()
  if (s === 'white') return [255, 255, 255, 1]
  if (s === 'black') return [0, 0, 0, 1]
  let m = /^#([0-9a-f]{3,8})$/.exec(s)
  if (m) {
    let h = m[1]
    if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join('')
    const n = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16))
    return [...n, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1]
  }
  m = /^rgba?\(([^)]+)\)$/.exec(s)
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number)
    return [p[0], p[1], p[2], p[3] ?? 1]
  }
  throw new Error(`cannot read the colour ${s}`)
}
const over = (fg, bg) => {
  const a = fg[3]
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a)).concat(1)
}
const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((v) => {
    v /= 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(fg, bg) {
  const b = parseColor(bg)
  const solidBg = b[3] < 1 ? over(b, [255, 255, 255, 1]) : b
  const f = over(parseColor(fg), solidBg)
  const x = lum(f)
  const y = lum(solidBg)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
const same = (a, b) => {
  const x = parseColor(a)
  const y = parseColor(b)
  return x.every((v, i) => Math.abs(v - y[i]) < (i === 3 ? 0.006 : 0.6))
}

// ---------------------------------------------------------------- the pairs
const TEXT = 4.5
const UI = 3
const LIGHT_AS_SHIPPED = new Set(['classic --text-tertiary on --bg-tertiary'])
function pairs(scheme) {
  const c = schemeColors(scheme)
  const out = []
  const add = (what, fg, bg, min) => out.push({ scheme, what, fg, bg, min, ratio: contrast(fg, bg), judged: min === TEXT || scheme === 'dark' })
  for (const [name, bg] of [['paper', c.paper], ['white (surface)', c.white], ['paper-deep', c.paperDeep]]) {
    add(`ink on ${name}`, c.ink, bg, TEXT)
    add(`ink-soft on ${name}`, c.inkSoft, bg, TEXT)
    add(`mute on ${name}`, c.mute, bg, TEXT)
    add(`danger on ${name}`, c.danger, bg, TEXT)
    if (name !== 'paper-deep') add(`ok on ${name}`, c.ok, bg, TEXT) // success words sit on paper or a card
    add(`line-strong against ${name}`, c.lineStrong, bg, UI)
    add(`keyline against ${name}`, c.keyline, bg, UI)
  }
  add('on-ink on ink (solid buttons)', c.onInk, c.ink, TEXT)
  add('danger on danger-tint', c.danger, c.dangerTint, TEXT)
  add('ink on danger-tint', c.ink, c.dangerTint, TEXT)
  for (const w of WASH_NAMES) {
    const x = c.wash[w]
    add(`on-wash on ${w}`, c.onWash, x.base, TEXT)
    add(`on-wash on ${w}-deep`, c.onWash, x.deep, TEXT)
    add(`ink on ${w}-tint`, c.ink, x.tint, TEXT)
    add(`mute on ${w}-tint`, c.mute, x.tint, TEXT)
    add(`${w} against the surface`, x.base, c.white, UI)
  }
  return out
}

// ---------------------------------------------------------------- tokens.css, compat.css, tokens.json
// The CSS blocks, as {name: value}: the light block is `.ofsa {`, the dark one the rule whose
// selector starts with html[data-ofsa-scheme='dark'].
function cssBlock(file, selector) {
  const css = fs.readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  const re = /([^{}]+)\{([^{}]*)\}/g
  const vars = {}
  let m
  let found = false
  while ((m = re.exec(css))) {
    const sel = m[1].trim().replace(/\s+/g, ' ')
    if (sel !== selector) continue
    found = true
    for (const d of m[2].split(';')) {
      const i = d.indexOf(':')
      if (i < 0) continue
      const k = d.slice(0, i).trim()
      if (k.startsWith('--')) vars[k] = d.slice(i + 1).trim()
    }
  }
  if (!found) throw new Error(`${path.basename(file)}: no rule ${selector}`)
  return vars
}
const CSS_NAME = {
  ink: '--a-ink', inkSoft: '--a-ink-soft', paper: '--a-paper', paperDeep: '--a-paper-deep', white: '--a-white',
  line: '--a-line', lineStrong: '--a-line-strong', mute: '--a-mute', scrim: '--a-scrim', danger: '--a-danger',
  dangerTint: '--a-danger-tint', ok: '--a-ok', onWash: '--a-on-wash', onPhoto: '--a-on-photo',
  keyline: '--a-keyline-color', shadow: '--a-shadow-color',
}
function syncProblems() {
  const problems = []
  const light = cssBlock(path.join(STYLES, 'tokens.css'), '.ofsa')
  const dark = cssBlock(path.join(STYLES, 'tokens.css'), "html[data-ofsa-scheme='dark'] .ofsa")
  // the light scope inside dark (.a-on-wash) must be the light values again
  const scopeVars = cssBlock(path.join(STYLES, 'tokens.css'), "html[data-ofsa-scheme='dark'] .ofsa .a-on-wash")
  for (const [k, v] of Object.entries(scopeVars)) {
    if (!light[k] || /var\(/.test(v) || !/^(#|rgb)/.test(v)) continue
    if (!same(v, light[k])) problems.push(`.a-on-wash: ${k} is ${v} but ${light[k]} in light`)
  }
  const resolve = (vars, v, fallback) => {
    // var(--a-ink) inside the same block, else the light block (the dark block only overrides)
    const m = /^var\((--[a-z-]+)\)$/.exec(v || '')
    if (!m) return v
    return resolve(vars, vars[m[1]] ?? fallback?.[m[1]], fallback)
  }
  for (const [scheme, vars] of [['light', light], ['dark', { ...light, ...dark }]]) {
    const c = schemeColors(scheme)
    for (const [k, name] of Object.entries(CSS_NAME)) {
      const v = resolve(vars, vars[name], light)
      if (v == null) problems.push(`${scheme}: tokens.css has no ${name}`)
      else if (!same(v, c[k])) problems.push(`${scheme}: ${name} is ${v} in tokens.css but ${c[k]} in tokens.js`)
    }
    for (const w of WASH_NAMES) {
      for (const [part, suffix] of [['base', ''], ['deep', '-deep'], ['tint', '-tint']]) {
        const name = `--a-${w}${suffix}`
        const v = resolve(vars, vars[name], light)
        if (!same(v, c.wash[w][part])) problems.push(`${scheme}: ${name} is ${v} in tokens.css but ${c.wash[w][part]} in tokens.js`)
      }
    }
  }
  const want = JSON.stringify(tokensJson(), null, 2) + '\n'
  const have = fs.existsSync(JSON_FILE) ? fs.readFileSync(JSON_FILE, 'utf8') : ''
  if (want !== have) problems.push('docs/app/tokens.json is not what tokens.js gives: run with --write-json')
  return problems
}
function compatPairs() {
  const out = []
  const LIGHT_SEL = '.ofsa, html.ofsa-on'
  for (const [scheme, sel] of [['light', LIGHT_SEL], ['dark', "html[data-ofsa-scheme='dark'] .ofsa, html.ofsa-on[data-ofsa-scheme='dark']"]]) {
    const v = cssBlock(path.join(STYLES, 'compat.css'), sel)
    const light = scheme === 'dark' ? cssBlock(path.join(STYLES, 'compat.css'), LIGHT_SEL) : v
    const get = (k) => v[k] ?? light[k]
    for (const bg of ['--bg-primary', '--bg-secondary', '--bg-tertiary']) {
      for (const fg of ['--text-primary', '--text-secondary', '--text-tertiary']) {
        const what = `classic ${fg} on ${bg}`
        out.push({ scheme, what, fg: get(fg), bg: get(bg), min: TEXT, ratio: contrast(get(fg), get(bg)), judged: !(scheme === 'light' && LIGHT_AS_SHIPPED.has(what)) })
      }
    }
  }
  return out
}

// ---------------------------------------------------------------- run
if (process.argv.includes('--write-json')) {
  fs.writeFileSync(JSON_FILE, JSON.stringify(tokensJson(), null, 2) + '\n')
  console.log(`wrote ${path.relative(process.cwd(), JSON_FILE)}`)
}
const all = [...pairs('light'), ...pairs('dark'), ...compatPairs()]
const failed = all.filter((p) => p.judged && p.ratio < p.min)
const shipped = all.filter((p) => !p.judged && p.ratio < p.min)
for (const p of VERBOSE ? all : [...failed, ...shipped]) {
  const tag = p.ratio >= p.min ? 'ok  ' : p.judged ? 'FAIL' : 'as shipped'
  console.log(`${tag.padEnd(10)} ${p.scheme.padEnd(5)} ${p.what.padEnd(44)} ${p.ratio.toFixed(2).padStart(5)}:1 (needs ${p.min})  ${p.fg} on ${p.bg}`)
}
const sync = syncProblems()
for (const s of sync) console.log(`OUT OF STEP ${s}`)
console.log(`check-contrast: ${all.length} pairs in light and dark, ${failed.length} below the line, ${shipped.length} light pairs as shipped (not judged); ${sync.length} token files out of step`)
process.exit(failed.length || sync.length ? 1 : 0)
