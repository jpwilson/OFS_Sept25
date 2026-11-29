#!/usr/bin/env node
// Every hard-coded colour in the new look (owner: dark core; plan A section 3, "Finding every
// hard-coded colour"). Colours come from the tokens (styles/tokens.css, tokens.js), so dark
// mode only has to change them in one place. This lists each hex, rgb()/rgba(), hsl()/hsla()
// and the colour words white and black in src/daylight/**/*.{css,js,jsx} outside the token
// files, and fails on any that colors-allow.json does not list with a reason.
//   node scripts/daylight/check-colors.mjs            exits 1 on a colour not allowed, or an allowance nothing uses
//   node scripts/daylight/check-colors.mjs --list     prints every colour found, allowed or not
// colors-allow.json: {"files": [{"glob", "reason"}], "lines": [{"file", "text", "reason"}]}
//   files: every colour in the matching files (map style, book engine, sample tools...)
//   lines: one line, found by its text (part of the line, after trimming), so it survives edits above it
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const FRONTEND = path.resolve(HERE, '../..')
const ROOT = path.join(FRONTEND, 'src/daylight')
const ALLOW = JSON.parse(fs.readFileSync(path.join(HERE, 'colors-allow.json'), 'utf8'))
const SKIP = new Set(['styles/tokens.css', 'styles/tokens.js', 'styles/compat.css'])
const LIST = process.argv.includes('--list')

const globRe = (g) => new RegExp(`^${g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '(?:.*/)?').replace(/\*\*/g, '.*').replace(/\*/g, '[^/]*')}$`)
const fileRules = (ALLOW.files || []).map((r) => ({ ...r, re: globRe(r.glob), used: 0 }))
const lineRules = (ALLOW.lines || []).map((r) => ({ ...r, used: 0 }))
for (const r of [...fileRules, ...lineRules]) if (!r.reason) throw new Error(`colors-allow.json: ${r.glob || r.file} has no reason`)

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (/\.(css|js|jsx|mjs)$/.test(e.name)) out.push(p)
  }
  return out
}

// CSS: any hex, colour function or colour word in a value. JS: the same inside a string.
const CSS_RE = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\(|(?<![-\w.$])(?:white|black)(?![-\w])/g
const JS_STR_RE = /(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g
const JS_RE = /^#[0-9a-fA-F]{3,8}$|\b(?:rgba?|hsla?)\(|#[0-9a-fA-F]{6}\b|\s#[0-9a-fA-F]{3}\b/
// a colour word in JS counts only as the value of a colour property (tone = 'white' is a name)
const JS_WORD_RE = /(?:color|background|fill|stroke|border\w*|outline\w*)['"]?\s*[:=]\s*\{?\s*['"](?:white|black)['"]/i
function findings(file) {
  const rel = path.relative(ROOT, file).split(path.sep).join('/')
  if (SKIP.has(rel)) return []
  const isCss = file.endsWith('.css')
  const out = []
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  let inComment = false
  lines.forEach((raw, i) => {
    let line = raw
    // drop comments: /* */ in CSS and JS, // in JS (not inside a URL)
    if (inComment) {
      const end = line.indexOf('*/')
      if (end < 0) return
      line = line.slice(end + 2)
      inComment = false
    }
    line = line.replace(/\/\*.*?\*\//g, '')
    const open = line.indexOf('/*')
    if (open >= 0) {
      line = line.slice(0, open)
      inComment = true
    }
    if (!isCss) line = line.replace(/(^|[^:'"`])\/\/.*$/, '$1')
    let hits = []
    if (isCss) {
      // a property's value, not a selector or a custom property's name
      const decl = line.includes(':') && !/[{]\s*$/.test(line) ? line.slice(line.indexOf(':') + 1) : ''
      hits = decl.match(CSS_RE) || []
      // url(#id) and quoted strings are not colours
      hits = hits.filter(() => !/url\(\s*#/.test(decl))
    } else {
      for (const s of line.match(JS_STR_RE) || []) {
        const body = s.slice(1, -1)
        if (/^#[A-Za-z][\w-]*$/.test(body) && !/^#[0-9a-fA-F]{3,8}$/.test(body)) continue // '#ofsa-overlays', '#top'
        if (JS_RE.test(body)) hits.push(body)
      }
      const w = line.match(JS_WORD_RE)
      if (w) hits.push(w[0])
      // a hex as a JSX attribute value written without braces: fill="#fff" is caught as a string above
    }
    if (hits.length) out.push({ file: rel, line: i + 1, text: raw.trim(), hits })
  })
  return out
}

const found = walk(ROOT).flatMap(findings)
const bad = []
for (const f of found) {
  const byFile = fileRules.find((r) => r.re.test(f.file))
  const byLine = lineRules.find((r) => r.file === f.file && f.text.includes(r.text))
  const rule = byLine || byFile
  if (rule) rule.used++
  else bad.push(f)
  if (LIST) console.log(`${rule ? 'allowed' : 'NEW    '} ${f.file}:${f.line}  ${f.text.slice(0, 140)}${rule ? `   (${rule.reason})` : ''}`)
}
const unused = [...fileRules.filter((r) => !r.used).map((r) => `files ${r.glob}`), ...lineRules.filter((r) => !r.used).map((r) => `lines ${r.file}: ${r.text}`)]
for (const f of bad) console.log(`NOT ALLOWED ${f.file}:${f.line}  ${f.text.slice(0, 160)}`)
for (const u of unused) console.log(`UNUSED ALLOWANCE ${u}`)
console.log(`check-colors: ${found.length} lines with a colour in src/daylight (token files skipped), ${found.length - bad.length} allowed with a reason, ${bad.length} not allowed; ${unused.length} allowances unused`)
console.log('Use a token from styles/tokens.css instead. A colour that must stay as it is goes in scripts/daylight/colors-allow.json with its reason.')
process.exit(bad.length || unused.length ? 1 : 0)
