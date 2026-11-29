// The overlap detector (owner: F0 / integration), shared by check-overlap.mjs and walk.mjs.
//
// detectOverlap() runs in the page (page.evaluate) and lists what a person would see collide
// on the screen as it stands:
//   text      visible text over other visible text
//   control   a control over another control, or text running into a control it is not part of
//   covered   text or a control under an opaque element of the page (not a bar)
//   offscreen text or a control on a fixed or sticky bar or sheet that reaches past the edge of
//             the screen, where no scrolling can bring it
//   hidden    text or a control under a fixed or sticky bar (the top bar, the tab bar, a sheet
//             footer, a floating button) that scrolling has no room to bring out, or one bar held
//             over another
// Things on a bar and things scrolling past it meet only for a moment: they count only when
// scrolling cannot part them.
// What it ignores: text faded below 20% or hidden, aria-hidden and inert subtrees, screen-
// reader-only text, the lines of one paragraph, anything mid-way through a one-off animation,
// everything behind an open modal (only the modal is checked), the parts of text clipped away
// by an overflow ancestor (it compares only what is left on screen, honouring absolute and
// fixed positioning), one box wholly inside another (a button on a photo), menus, popovers and
// toasts lying over the page on purpose, map pins (the map places them), and anything under a
// translucent layer (a gradient, a scrim).
//
// sweep(page, opts) scrolls the page (or, with a modal open, the modal's scroller) from top to
// bottom in half-screen steps, then every scroller still on the screen to its end, and collects
// detectOverlap() at every step.
//
// --contrast (on the command line of the script that imports this, e.g. check-overlap.mjs; put
// it last or give it a value: --contrast on) also collects detectContrast() at every step of
// the sweep (not for noSweep scenes or a replay):
//   contrast  visible text whose colour, against what is really painted under it (the
//             alpha-composited backgrounds found with elementsFromPoint), is below 4.5:1, or 3:1
//             for large text (24px, or 18.66px bold). Text over a photo, a gradient or a canvas
//             is counted as "on image" for a person to look at, not judged. Disabled controls
//             and map labels are left out.
//   island    with the page in dark (html[data-ofsa-scheme='dark']): an element covering at least
//             2% of the screen, not a photo, video, canvas or map, filled with a light neutral
//             colour (luminance above 0.6, little colour): a part still drawn for light. The
//             washes are colours, not islands, and a solid control (light in dark on purpose)
//             is not one either.

/* eslint-disable no-undef */
export function detectOverlap() {
  const VW = innerWidth
  const VH = innerHeight
  const styles = new Map()
  const cs = (e) => {
    let s = styles.get(e)
    if (!s) styles.set(e, (s = getComputedStyle(e)))
    return s
  }
  const alpha = (c) => {
    if (!c || c === 'transparent') return 0
    const m = c.match(/\(([^)]+)\)/)
    if (!m) return 1
    // rgba(r, g, b, a); color(srgb r g b / a) and oklch(l c h / a), as color-mix() computes
    const a = m[1].includes('/') ? m[1].split('/')[1].trim() : m[1].split(',').length === 4 ? m[1].split(',')[3].trim() : null
    return a == null ? 1 : parseFloat(a) * (a.endsWith('%') ? 0.01 : 1)
  }
  const opaque = (e) => {
    if (e.matches('img,video,canvas,picture,iframe')) return true
    const s = cs(e)
    if (s.backdropFilter && s.backdropFilter !== 'none') return true
    if (/url\(/.test(s.backgroundImage)) return true
    return alpha(s.backgroundColor) >= 0.5
  }
  // mid-way through a one-off animation (a card fading in, a sheet sliding up): not settled
  // yet, so not judged. Endless ones (a spinner, a pulse) do not count.
  const moving = new Set()
  for (const a of document.getAnimations?.() || []) {
    const t = a.effect?.target
    const timing = a.effect?.getComputedTiming?.()
    if (t && a.playState === 'running' && timing && timing.iterations !== Infinity) moving.add(t)
  }
  // visible at all: not hidden, not aria-hidden or inert, not faded out, not still arriving
  const shown = new Map()
  const isShown = (el) => {
    if (shown.has(el)) return shown.get(el)
    let o = 1
    let ok = true
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (moving.has(e)) { ok = false; break }
      const s = cs(e)
      if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse') { ok = false; break }
      if (e.getAttribute('aria-hidden') === 'true' || e.inert) { ok = false; break }
      if (s.clip === 'rect(0px, 0px, 0px, 0px)' || s.clipPath === 'inset(50%)') { ok = false; break }
      o *= +s.opacity
    }
    ok = ok && o >= 0.2
    shown.set(el, ok)
    return ok
  }
  // the part of rect r left on screen once every overflow ancestor of el has clipped it
  const clip = (el, r) => {
    let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom
    let needCB = false
    for (let e = el; e && e !== document.documentElement && e !== document.body; e = e.parentElement) {
      const s = cs(e)
      const positioned = s.position !== 'static' || s.transform !== 'none' || s.filter !== 'none' || s.contain.includes('paint')
      if (needCB && !positioned) continue // an absolute box escapes this ancestor's overflow
      needCB = false
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
        const b = e.getBoundingClientRect()
        const left = b.left + e.clientLeft, top = b.top + e.clientTop
        if (s.overflowX !== 'visible') { x1 = Math.max(x1, left); x2 = Math.min(x2, left + (e.clientWidth || b.width)) }
        if (s.overflowY !== 'visible') { y1 = Math.max(y1, top); y2 = Math.min(y2, top + (e.clientHeight || b.height)) }
      }
      if (s.position === 'fixed') break
      if (s.position === 'absolute') needCB = true
    }
    x1 = Math.max(x1, 0); y1 = Math.max(y1, 0); x2 = Math.min(x2, VW); y2 = Math.min(y2, VH)
    return x2 - x1 >= 3 && y2 - y1 >= 3 ? { left: x1, top: y1, right: x2, bottom: y2, width: x2 - x1, height: y2 - y1 } : null
  }
  const blockOf = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const d = cs(e).display
      if (!(d === 'inline' || d === 'contents')) return e
    }
    return document.body
  }
  const uiPath = (el) => {
    const parts = []
    for (let e = el; e && e !== document.body && parts.length < 2; e = e.parentElement) if (e.dataset?.ui) parts.unshift(e.dataset.ui)
    return parts.join('>')
  }
  const desc = (el, text) => {
    const cls = typeof el.className === 'string' && el.className ? `.${el.className.split(/\s+/)[0].replace(/^_?([A-Za-z]+)_.*$/, '$1')}` : ''
    const ui = uiPath(el)
    return `${ui ? `[${ui}] ` : ''}${el.tagName.toLowerCase()}${cls}${text ? ` "${text}"` : ''}`
  }

  // ---------------------------------------------------------------- the scope: an open modal, else the page
  // layers lying over the page on purpose, for a moment or until closed: overlays, menus,
  // popovers (the reaction tray), the lightbox, toasts
  const OVERLAY = '#ofsa-overlays, [role="menu"], [role="listbox"], [role="tooltip"], [role="dialog"], [data-ui="reaction-tray"], .yarl__portal, .maplibregl-popup, [class*="toast" i]'
  const modals = [...document.querySelectorAll('[aria-modal="true"], .yarl__portal_open, dialog[open]')].filter((m) => {
    if (!isShown(m)) return false
    const b = m.getBoundingClientRect()
    return b.width > 40 && b.height > 40
  })
  let scope = document.body
  for (const m of modals) {
    // the topmost: the one hit at the middle of its own box
    const b = m.getBoundingClientRect()
    const hit = document.elementFromPoint(Math.min(VW - 1, b.left + b.width / 2), Math.min(VH - 1, Math.max(0, b.top + b.height / 2)))
    if (hit && m.contains(hit)) scope = m
  }
  if (scope === document.body && modals.length) scope = modals[modals.length - 1]

  // ---------------------------------------------------------------- what is on screen
  // Map pins and their labels crowd wherever places lie close together at the zoom shown; the
  // map, not the layout, decides that (and a person zooms in). They are left to the map.
  const SKIP = 'script,style,noscript,template,svg title,.maplibregl-marker,.maplibregl-canvas-container'
  const leaves = [] // {el, blk, r, text, kind:'text'|'control'}
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const t = walker.currentNode
    const text = t.textContent.replace(/\s+/g, ' ').trim()
    if (!text) continue
    const el = t.parentElement
    if (!el) continue
    // cheap first: most of a long page is off screen
    const eb = el.getBoundingClientRect()
    if (eb.bottom < 0 || eb.top > VH || (eb.width === 0 && eb.height === 0)) continue
    if (el.closest(SKIP) || !isShown(el)) continue
    const range = document.createRange()
    range.selectNodeContents(t)
    for (const b of range.getClientRects()) {
      if (b.width < 3 || b.height < 4 || b.bottom < 0 || b.top > VH || b.right < 0 || b.left > VW) continue
      const r = clip(el, b)
      if (!r) continue
      // most of the line cut away by a clipping ancestor: a scroller or ellipsis doing its job
      if (r.height < b.height * 0.5) continue
      leaves.push({ el, blk: blockOf(el), r, full: b, text: text.slice(0, 40), kind: 'text' })
    }
  }
  const CONTROL = 'a[href],button,input:not([type="hidden"]),select,textarea,[role="button"],[role="link"],[role="radio"],[role="tab"],[role="checkbox"],[role="switch"],[role="menuitem"],summary'
  const controls = []
  for (const el of scope.querySelectorAll(CONTROL)) {
    const b = el.getBoundingClientRect()
    if (b.width < 8 || b.height < 8 || b.bottom < 0 || b.top > VH || b.right < 0 || b.left > VW) continue
    if (el.closest(SKIP) || !isShown(el)) continue
    const r = clip(el, b)
    if (!r || r.width < 8 || r.height < 8) continue
    // an input hidden inside its label (custom checkbox, file input): its label is the control
    if (el.matches('input') && (cs(el).opacity === '0' || b.width * b.height < 100)) continue
    const label = (el.getAttribute('aria-label') || el.textContent || el.value || el.placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 40)
    controls.push({ el, r, text: label, kind: 'control' })
  }

  const inter = (a, b) => {
    const x = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    return x > 0 && y > 0 ? { x, y, cx: (Math.max(a.left, b.left) + Math.min(a.right, b.right)) / 2, cy: (Math.max(a.top, b.top) + Math.min(a.bottom, b.bottom)) / 2 } : null
  }
  const layerOf = (e) => {
    for (let n = e; n && n !== document.body; n = n.parentElement) {
      const p = cs(n).position
      if (p === 'fixed' || p === 'sticky') return n
    }
    return null
  }
  const contains = (e, x, y) => {
    const b = e.getBoundingClientRect()
    return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom
  }
  // At (x, y), is the lower of two elements actually seen, or does something opaque lie between?
  const bothSeen = (x, y, a, b) => {
    const stack = document.elementsFromPoint(x, y)
    const find = (el) => stack.findIndex((e) => e === el || el.contains(e))
    const ia = find(a), ib = find(b)
    if (ia < 0 || ib < 0) {
      // one is not hit-testable (pointer-events: none, an SVG drawing). If just one of them sits in
      // a fixed or sticky bar, the bar is on top: an opaque part of the bar hides the other.
      const la = layerOf(a), lb = layerOf(b)
      if (la === lb) return true
      const [topEl, layer, lowEl] = la && !la.contains(b) ? [a, la, b] : [b, lb, a]
      if (!layer || layer.contains(lowEl)) return true
      for (let e = topEl; e; e = e.parentElement) {
        if (opaque(e) && contains(e, x, y)) return false
        if (e === layer) break
      }
      return true
    }
    const [up, low, lowEl] = ia < ib ? [ia, ib, b] : [ib, ia, a]
    for (let i = up + 1; i < low; i++) {
      const e = stack[i]
      // the lower one's own ancestors are its background; anything else opaque hides it
      if (e.contains(lowEl)) continue
      if (opaque(e)) return false
    }
    return true
  }
  const scrollsY = (e) => {
    const s = cs(e)
    return (s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1
  }
  // every vertical scroller el sits in, up to a fixed layer (null: a fixed layer that does not scroll)
  const scrollersOf = (el) => {
    const list = []
    for (let e = el.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      if (scrollsY(e)) list.push(e)
      if (cs(e).position === 'fixed') return list
    }
    list.push(document.scrollingElement)
    return list
  }
  const heldInPlace = (e) => {
    const st = cs(e)
    if (st.position === 'fixed') return true
    const b = e.getBoundingClientRect()
    const top = parseFloat(st.top)
    const bottom = parseFloat(st.bottom)
    return (!Number.isNaN(top) && Math.abs(b.top - top) < 2) || (!Number.isNaN(bottom) && Math.abs(VH - b.bottom - bottom) < 2)
  }
  const atEnd = (s, up) => (up ? s.scrollTop <= 1 : s.scrollTop + s.clientHeight >= s.scrollHeight - 1)
  // t lies under a fixed or sticky bar (layer) it is not on: can scrolling bring it out? Down:
  // it rises past the bar's top edge. Up: it sinks past the bar's bottom edge and is still on
  // the screen. Room is what its scrollers have left. Returns why not, or null.
  const stuckUnder = (t, layer, part) => {
    const r = t.r
    // the bar, with whatever of it stands out of its box (the tab bar's raised New disc)
    const box = layer.getBoundingClientRect()
    const pb = part ? part.getBoundingClientRect() : box
    const lb = { top: Math.min(box.top, pb.top), bottom: Math.max(box.bottom, pb.bottom), height: box.height }
    const side = lb.height > VH * 0.8 // a side panel: scrolling up or down never clears it
    // itself on a bar held in place (fixed, or sticky and resting at its offset): one bar on
    // another, and scrolling cannot part them while they are held
    const own = layerOf(t.el)
    const held = own && !own.contains(layer) && !layer.contains(own) && heldInPlace(own)
    const scrollers = scrollersOf(t.el)
    const roomDown = scrollers.reduce((n, sc) => n + Math.max(0, sc.scrollHeight - sc.clientHeight - sc.scrollTop), 0)
    const roomUp = scrollers.reduce((n, sc) => n + Math.max(0, sc.scrollTop), 0)
    // a line of text must come out whole; a control taller than a finger, by a finger's height
    const h = t.kind === 'control' ? Math.min(r.height, 44) : r.height
    const canDown = lb.top > h && roomDown >= r.top + h - lb.top - 1
    const canUp = roomUp >= lb.bottom - (r.bottom - h) - 1 && lb.bottom + h <= VH
    if (!side && !held && (canDown || canUp)) return null
    const below = (lb.top + lb.bottom) / 2 > VH / 2 // which half of the screen the bar keeps to
    return held ? 'a bar under another bar' : side ? 'under a side panel' : below ? 'under a bar below it, and no scrolling brings it out' : 'under a bar above it, and no scrolling brings it out'
  }
  // Two things on different layers: one on a fixed or sticky bar, the other scrolling past it.
  // They meet only for good if scrolling cannot part them. Returns false to let them pass.
  const POPOVER = '[role="menu"], [role="listbox"], [role="tooltip"], [data-ui="reaction-tray"], .maplibregl-popup, [class*="toast" i]'
  const meetForGood = (a, c) => {
    // a popover the person opened lies over the rest on purpose, until it closes
    const pa = a.el.closest(POPOVER), pc = c.el.closest(POPOVER)
    if (pa !== pc) return false
    const la = layerOf(a.el), lc = layerOf(c.el)
    const barA = la && !la.contains(c.el) ? la : null
    const barC = lc && !lc.contains(a.el) ? lc : null
    if (!barA && !barC) return true
    if (barA && barC) return heldInPlace(barA) && heldInPlace(barC)
    return barA ? !!stuckUnder(c, barA, a.el) : !!stuckUnder(a, barC, c.el)
  }
  // one box wholly inside the other: a button floating on a photo, a label on its own tile,
  // the show-password button inside its field. Placed there on purpose.
  const within = (a, b) => a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1
  const nested = (a, b) => within(a, b) || within(b, a)
  const out = []
  const rectOf = (r) => ({ x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) })
  const push = (kind, a, b, extra = {}) => out.push({ kind, a: desc(a.el, a.text), b: b ? desc(b.el, b.text) : extra.by, ra: rectOf(a.r), rb: b ? rectOf(b.r) : extra.rb, note: extra.note })

  // ---------------------------------------------------------------- text over text
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      const a = leaves[i], c = leaves[j]
      if (a.blk === c.blk || a.el === c.el) continue
      const o = inter(a.r, c.r)
      if (!o || o.x <= 3 || o.y <= Math.min(a.r.height, c.r.height) * 0.3) continue
      if (!bothSeen(o.cx, o.cy, a.el, c.el) || !meetForGood(a, c)) continue
      push('text', a, c)
    }
  }
  // ---------------------------------------------------------------- controls over controls, text into controls
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i], c = controls[j]
      if (a.el.contains(c.el) || c.el.contains(a.el)) continue
      const o = inter(a.r, c.r)
      if (!o || o.x <= 4 || o.y <= 4 || nested(a.r, c.r)) continue
      if (!bothSeen(o.cx, o.cy, a.el, c.el) || !meetForGood(a, c)) continue
      push('control', a, c)
    }
  }
  for (const t of leaves) {
    for (const c of controls) {
      if (c.el.contains(t.el) || t.el.contains(c.el)) continue
      // a control's own visible label sitting next to it (label[for], aria-labelledby)
      if (t.el.closest('label') && t.el.closest('label').contains(c.el)) continue
      const o = inter(t.r, c.r)
      if (!o || o.x <= 3 || o.y <= t.r.height * 0.3 || within(t.r, c.r)) continue
      if (!bothSeen(o.cx, o.cy, t.el, c.el) || !meetForGood(t, c)) continue
      push('control', t, c, { note: 'text runs into a control' })
    }
  }

  // ---------------------------------------------------------------- covered, and hidden under a bar for good
  const seenCover = new Set()
  for (const t of [...leaves, ...controls]) {
    const r = t.r
    const xs = r.width > 48 ? [r.left + r.width * 0.2, r.left + r.width / 2, r.left + r.width * 0.8] : [r.left + r.width / 2]
    const y = r.top + r.height / 2
    let hit = null
    for (const x of xs) {
      const stack = document.elementsFromPoint(x, y)
      // not hit-testable itself (pointer-events: none): its place in the stack is unknown, so
      // only a bar it is not on can be said to cover it
      const placed = stack.some((e) => e === t.el || t.el.contains(e))
      for (const e of stack) {
        if (e === t.el || t.el.contains(e) || e.contains(t.el)) break
        if (!opaque(e)) continue
        if (!placed) {
          const l = layerOf(e)
          if (!l || l.contains(t.el) || layerOf(t.el)) continue
        }
        hit = e
        break
      }
      if (hit) break
    }
    if (!hit) continue
    // menus, popovers, the lightbox, a tooltip: lying over the page on purpose
    const ov = hit.closest(OVERLAY)
    if (ov && !ov.contains(t.el)) continue
    const layer = layerOf(hit)
    const key = `${t.kind}|${desc(t.el, t.text)}`
    if (seenCover.has(key)) continue
    seenCover.add(key)
    if (layer && !layer.contains(t.el)) {
      const note = stuckUnder(t, layer, hit)
      if (note) push('hidden', t, null, { by: desc(layer, ''), rb: rectOf(layer.getBoundingClientRect()), note })
    } else if (!layer || layer.contains(t.el)) {
      push('covered', t, null, { by: desc(hit, ''), rb: rectOf(hit.getBoundingClientRect()) })
    }
  }
  // ---------------------------------------------------------------- off the screen for good
  // A bar or sheet held in place that reaches past the top or bottom of the screen: whatever of
  // it lies out there, with every scroller it sits in already at its end, cannot be reached.
  const held = [...scope.querySelectorAll('*')].filter((e) => {
    const p = cs(e).position
    if (p !== 'fixed' && p !== 'sticky') return false
    if (e.closest(SKIP) || !isShown(e) || !heldInPlace(e)) return false
    const b = e.getBoundingClientRect()
    return b.width > 0 && (b.bottom > VH + 4 || b.top < -4)
  })
  const offSeen = new Set()
  for (const layer of held) {
    const items = []
    const tw = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT)
    while (tw.nextNode()) {
      const t = tw.currentNode
      const text = t.textContent.replace(/\s+/g, ' ').trim()
      if (text && t.parentElement) items.push({ el: t.parentElement, text: text.slice(0, 40), kind: 'text' })
    }
    for (const el of layer.querySelectorAll(CONTROL)) items.push({ el, text: (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40), kind: 'control' })
    for (const it of items) {
      if (offSeen.has(it.el) || it.el.closest(SKIP) || !isShown(it.el)) continue
      const b = it.el.getBoundingClientRect()
      if (b.width < 3 || b.height < 4) continue
      const down = b.bottom > VH + 4
      const up = b.top < -4
      if (!down && !up) continue
      // clipped away by a scroller inside the layer: scrolling that scroller is the way there
      const scrollers = scrollersOf(it.el)
      if (!scrollers.every((sc) => atEnd(sc, up && !down))) continue
      offSeen.add(it.el)
      const r = { left: Math.max(0, b.left), top: Math.max(0, Math.min(b.top, VH - 8)), width: Math.min(b.width, VW), height: Math.max(4, Math.min(b.bottom, VH) - Math.max(0, Math.min(b.top, VH - 8))) }
      push('offscreen', { ...it, r }, null, { by: desc(layer, ''), rb: rectOf(layer.getBoundingClientRect()), note: down ? 'past the bottom of the screen, on a bar or sheet that does not scroll there' : 'past the top of the screen, on a bar or sheet that does not scroll there' })
    }
  }
  return { findings: out, scope: scope === document.body ? 'page' : desc(scope, ''), leaves: leaves.length, controls: controls.length }
}
/* eslint-enable no-undef */

export const CONTRAST = (() => {
  const i = typeof process === 'undefined' ? -1 : process.argv.indexOf('--contrast')
  return i >= 0 && process.argv[i + 1] !== 'off'
})()

/* eslint-disable no-undef */
export function detectContrast() {
  const VW = innerWidth
  const VH = innerHeight
  const dark = document.documentElement.getAttribute('data-ofsa-scheme') === 'dark'
  const parse = (c) => {
    if (!c || c === 'transparent') return [0, 0, 0, 0]
    let m = /^rgba?\(([^)]+)\)$/.exec(c)
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat)
      return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]
    }
    m = /^color\(srgb ([^)]+)\)$/.exec(c)
    if (m) {
      const [rgb, a] = m[1].split('/')
      const p = rgb.trim().split(/\s+/).map((v) => parseFloat(v) * 255)
      return [p[0], p[1], p[2], a == null ? 1 : parseFloat(a)]
    }
    return null
  }
  const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1)
  const lum = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => {
      v /= 255
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
    })
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)
  const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
  const styles = new Map()
  const cs = (e) => {
    let s = styles.get(e)
    if (!s) styles.set(e, (s = getComputedStyle(e)))
    return s
  }
  const opacityOf = (el) => {
    let o = 1
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      const s = cs(e)
      if (s.display === 'none' || s.visibility !== 'visible' || e.getAttribute('aria-hidden') === 'true' || e.inert) return 0
      if (s.clip === 'rect(0px, 0px, 0px, 0px)' || s.clipPath === 'inset(50%)') return 0
      o *= +s.opacity
    }
    return o
  }
  const SKIP = 'script,style,noscript,template,svg,.maplibregl-map,.maplibregl-marker,:disabled,[aria-disabled="true"]'
  const MEDIA = 'img,video,canvas,picture,iframe,svg image,.maplibregl-map'
  const CONTROLS = 'a[href],button,input,select,textarea,[role="button"],[role="radio"],[role="tab"],[role="switch"],[role="menuitem"],[role="option"]'
  const modals = [...document.querySelectorAll('[aria-modal="true"], .yarl__portal_open, dialog[open]')].filter((m) => opacityOf(m) > 0.2)
  const scope = modals[modals.length - 1] || document.body
  const desc = (el, text) => {
    const parts = []
    for (let e = el; e && e !== document.body && parts.length < 2; e = e.parentElement) if (e.dataset?.ui) parts.unshift(e.dataset.ui)
    const cls = typeof el.className === 'string' && el.className ? `.${el.className.split(/\s+/)[0].replace(/^_?([A-Za-z]+)_.*$/, '$1')}` : ''
    return `${parts.length ? `[${parts.join('>')}] ` : ''}${el.tagName.toLowerCase()}${cls}${text ? ` "${text}"` : ''}`
  }
  const rectOf = (b) => ({ x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) })
  // what is painted under a point, below `el`: composite the backgrounds top down until opaque
  const under = (el, x, y) => {
    const stack = document.elementsFromPoint(x, y)
    // the text's own element must be hit there: if not, it is clipped away or under something
    let i = stack.indexOf(el)
    if (i < 0) return { covered: true }
    // something opaque painted over the text (a sticky header it has scrolled under): not seen
    for (let k = 0; k < i; k++) {
      const c = parse(cs(stack[k]).backgroundColor)
      if (stack[k].matches(MEDIA) || (c && c[3] >= 0.5) || cs(stack[k]).backgroundImage !== 'none') return { covered: true }
    }
    const layers = []
    for (; i < stack.length; i++) {
      const e = stack[i]
      if (e.matches(MEDIA)) return { image: true }
      const s = cs(e)
      if (s.backgroundImage && s.backgroundImage !== 'none') return { image: true }
      const c = parse(s.backgroundColor)
      if (!c) return { image: true }
      if (c[3] > 0) layers.push(c)
      if (c[3] >= 0.999) break
    }
    let bg = [255, 255, 255, 1]
    for (let j = layers.length - 1; j >= 0; j--) bg = over(layers[j], bg)
    return { bg }
  }
  const out = []
  const seen = new Set()
  // elementsFromPoint skips pointer-events: none, which a sliding indicator or a decorative
  // fill often has: let every element be hit while looking
  const hitAll = document.createElement('style')
  hitAll.textContent = '*,*::before,*::after{pointer-events:auto!important}'
  document.head.appendChild(hitAll)
  const tw = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT)
  while (tw.nextNode()) {
    const t = tw.currentNode
    const text = t.textContent.replace(/\s+/g, ' ').trim()
    const el = t.parentElement
    if (!text || !el || seen.has(el) || el.closest(SKIP)) continue
    seen.add(el)
    const range = document.createRange()
    range.selectNodeContents(t)
    const b = range.getBoundingClientRect()
    if (b.width < 2 || b.height < 4 || b.bottom < 0 || b.top > VH || b.right < 0 || b.left > VW) continue
    const o = opacityOf(el)
    if (o < 0.2) continue
    const s = cs(el)
    const fg = parse(s.color)
    if (!fg) continue
    fg[3] *= o
    const x = Math.min(VW - 1, Math.max(0, b.left + Math.min(b.width / 2, 12)))
    const y = Math.min(VH - 1, Math.max(0, b.top + b.height / 2))
    const u = under(el, x, y)
    if (u.image || u.covered) continue
    const r = ratio(over(fg, u.bg), u.bg)
    const size = parseFloat(s.fontSize)
    const large = size >= 24 || (size >= 18.66 && +s.fontWeight >= 700)
    const min = large ? 3 : 4.5
    if (r < min) out.push({ kind: 'contrast', a: desc(el, text.slice(0, 40)), b: '', ra: rectOf(b), note: `${r.toFixed(2)}:1, needs ${min}: ${hex(fg)} on ${hex(u.bg)}` })
  }
  hitAll.remove()
  if (dark) {
    const area = VW * VH * 0.02
    const flagged = []
    for (const e of scope.querySelectorAll('*')) {
      // a solid control (button, link, chosen chip) is light in dark on purpose: ink fill, navy words
      // and a wash container's own light scope (.a-on-wash, styles/tokens.css) is drawn light on purpose
      if (e.matches(MEDIA) || e.matches(CONTROLS) || e.closest('.maplibregl-map, svg, .a-on-wash') || flagged.some((f) => f.contains(e))) continue
      const b = e.getBoundingClientRect()
      const w = Math.min(b.right, VW) - Math.max(b.left, 0)
      const h = Math.min(b.bottom, VH) - Math.max(b.top, 0)
      if (w <= 0 || h <= 0 || w * h < area) continue
      const c = parse(cs(e).backgroundColor)
      if (!c || c[3] < 0.9) continue
      const chroma = Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2])
      if (lum(c) <= 0.6 || chroma > 48 || opacityOf(e) < 0.2) continue
      flagged.push(e)
      out.push({ kind: 'island', a: desc(e, ''), b: '', ra: rectOf(b), note: `light ${hex(c)} over ${Math.round((w * h * 100) / (VW * VH))}% of the screen in dark` })
    }
  }
  return { findings: out }
}
/* eslint-enable no-undef */

// With a modal open, mark its main vertical scroller [data-overlap-scroller]: 'inner', 'none'
// (a modal with nothing to scroll), or null (no modal: the page scrolls).
export function markScroller(page) {
  return page.evaluate(() => {
    const modals = [...document.querySelectorAll('[aria-modal="true"], .yarl__portal_open')]
    const m = modals[modals.length - 1]
    if (!m) return null
    let best = null
    for (const e of m.querySelectorAll('*')) {
      const s = getComputedStyle(e)
      if ((s.overflowY === 'auto' || s.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 4) {
        if (!best || e.clientHeight * e.clientWidth > best.clientHeight * best.clientWidth) best = e
      }
    }
    if (!best) return 'none'
    best.setAttribute('data-overlap-scroller', '')
    return 'inner'
  })
}

// Scroll the page (or the open modal's main scroller) top to bottom and collect what collides.
// Returns {findings: [{...finding, at: {page, inner}}], steps}.
export async function sweep(page, { settle = 250, maxSteps = 100, onFinding } = {}) {
  const seen = new Map()
  const target = await markScroller(page)
  const scrollTo = (y) => page.evaluate(([t, y]) => {
    const el = t === 'inner' ? document.querySelector('[data-overlap-scroller]') : document.scrollingElement
    // a modal with nothing to scroll: one look, where it stands
    if (t !== 'none') el.scrollTo({ top: y, behavior: 'instant' })
    if (t === 'none') return { y: 0, max: 0, page: window.scrollY, inner: 0 }
    return { y: el.scrollTop, max: el.scrollHeight - el.clientHeight, page: window.scrollY, inner: t === 'inner' ? el.scrollTop : 0 }
  }, [target, y])
  const vh = page.viewportSize().height
  const step = Math.max(120, Math.round(vh * 0.5))
  let y = 0
  let steps = 0
  for (;;) {
    const at = await scrollTo(y)
    await page.waitForTimeout(settle)
    const res = await page.evaluate(detectOverlap)
    if (CONTRAST) res.findings.push(...(await page.evaluate(detectContrast)).findings)
    steps++
    for (const f of res.findings) {
      const key = `${f.kind}|${f.a}|${f.b}`
      if (seen.has(key)) continue
      const rec = { ...f, at: { page: at.page, inner: at.inner }, scope: res.scope }
      seen.set(key, rec)
      if (onFinding) await onFinding(rec)
    }
    if (at.y >= at.max - 1 || steps >= maxSteps) {
      // the page at its end: scroll every scroller still on the screen (a rail, a panel, a
      // list) to its own end too, and look once more
      const moved = await page.evaluate(() => {
        let n = 0
        for (const e of document.querySelectorAll('body *')) {
          const s = getComputedStyle(e)
          if (!(s.overflowY === 'auto' || s.overflowY === 'scroll') || e.scrollHeight <= e.clientHeight + 4) continue
          const b = e.getBoundingClientRect()
          if (b.bottom < 0 || b.top > innerHeight || b.height < 40 || e.closest('.maplibregl-map')) continue
          e.scrollTo({ top: e.scrollHeight, behavior: 'instant' })
          n++
        }
        return n
      })
      if (moved) {
        await page.waitForTimeout(settle)
        const res = await page.evaluate(detectOverlap)
        for (const f of res.findings) {
          const key = `${f.kind}|${f.a}|${f.b}`
          if (seen.has(key)) continue
          const rec = { ...f, at: { page: at.page, inner: at.inner, innerEnds: true }, scope: res.scope }
          seen.set(key, rec)
          if (onFinding) await onFinding(rec)
        }
      }
      break
    }
    // a feed that grows as it scrolls: keep going, up to maxSteps
    y = Math.min(at.y + step, at.max)
  }
  return { findings: [...seen.values()], steps }
}

// Outline the boxes of some findings on the page (for a screenshot), and remove them again.
export async function highlight(page, findings) {
  await page.evaluate((fs) => {
    const host = document.createElement('div')
    host.id = 'overlap-highlight'
    host.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647'
    for (const f of fs) {
      for (const [r, c] of [[f.ra, '#e0007a'], [f.rb, '#ff8a00']]) {
        if (!r) continue
        const d = document.createElement('div')
        d.style.cssText = `position:absolute;left:${r.x - 2}px;top:${r.y - 2}px;width:${r.w + 4}px;height:${r.h + 4}px;outline:2px solid ${c};background:${c}22`
        host.appendChild(d)
      }
    }
    document.body.appendChild(host)
  }, findings)
}
export const unhighlight = (page) => page.evaluate(() => document.getElementById('overlap-highlight')?.remove())
