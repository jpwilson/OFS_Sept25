// Daylight tokens as JS values (owner: F0), for places CSS variables cannot reach: the
// MapLibre style, SVG sketches, canvas, docs/app/tokens.json and the iOS port.
// Keep in step with tokens.css (same names without the --a- prefix).
// Plain data: no JSX, no browser globals, explicit extensions (Node scripts import this).

// COLOR is the light scheme, which drawings that are kept or printed (the saved family-tree
// image, the book) and the map style always use. COLOR_DARK is the dark scheme; use
// schemeColors(scheme) for anything drawn on screen that should follow it.
export const COLOR = {
  ink: '#101B3B',
  paper: '#F4F7FB',
  paperDeep: '#E3E9F2',
  white: '#FFFFFF',
  line: 'rgba(16,27,59,0.14)',
  lineStrong: 'rgba(16,27,59,0.28)',
  mute: 'rgba(16,27,59,0.66)',
  inkSoft: '#24315A',
  scrim: 'rgba(16,27,59,0.38)',
  danger: '#C4253B',
  dangerTint: '#FFF1F3',
  ok: '#1A7A43',
  onWash: '#101B3B', // text on any wash, in both schemes
  onInk: '#FFFFFF', // text on an ink fill (a solid button): the surface colour
  onPhoto: '#FFFFFF', // captions and controls over photos, in both schemes
  keyline: '#101B3B',
  shadow: '#101B3B',
}

/** The dark scheme: a navy night version of the same look (the round's plan A section 3). */
export const COLOR_DARK = {
  ink: '#EEF2FA',
  paper: '#0D1430',
  paperDeep: '#212C52',
  white: '#162043',
  line: 'rgba(238,242,250,0.18)',
  lineStrong: 'rgba(238,242,250,0.38)',
  mute: '#B6BCCB',
  inkSoft: '#C8D1E6',
  scrim: 'rgba(3,6,18,0.62)',
  danger: '#FF7A8C',
  dangerTint: '#3D2443',
  ok: '#6FD99A',
  onWash: '#101B3B',
  onInk: '#162043',
  onPhoto: '#FFFFFF',
  keyline: '#8D94A8',
  shadow: '#02050F',
}

/** Each wash: base, deep (pressed, floors), tint (quiet backgrounds). Text on all of them is ink. */
export const WASH = {
  tide: { base: '#19CFC7', deep: '#0FB8B1', tint: '#D1F5F3' },
  azure: { base: '#3AA8FF', deep: '#1F93F0', tint: '#D8EDFF' },
  fizz: { base: '#FF62C4', deep: '#F247AF', tint: '#FFDDF2' },
  zest: { base: '#FF8A1F', deep: '#F27405', tint: '#FFE5CC' },
  lime: { base: '#C6F135', deep: '#AEDB1C', tint: '#F1FBD0' },
  sun: { base: '#FFD43B', deep: '#F2C21C', tint: '#FFF4CC' },
  violet: { base: '#A98BFF', deep: '#8F6CF5', tint: '#ECE5FF' },
}
export const WASH_NAMES = Object.keys(WASH)

/** The washes in dark: the same colours, with tints of 20% wash in the dark surface. */
export const WASH_DARK = {
  tide: { ...WASH.tide, tint: '#17435D' },
  azure: { ...WASH.azure, tint: '#1D3B69' },
  fizz: { ...WASH.fizz, tint: '#452D5D' },
  zest: { ...WASH.zest, tint: '#45353C' },
  lime: { ...WASH.lime, tint: '#394A40' },
  sun: { ...WASH.sun, tint: '#454441' },
  violet: { ...WASH.violet, tint: '#333569' },
}

/** Every colour of one scheme ('light' | 'dark'): COLOR or COLOR_DARK, plus wash: WASH or WASH_DARK. */
export function schemeColors(scheme) {
  return scheme === 'dark' ? { ...COLOR_DARK, wash: WASH_DARK } : { ...COLOR, wash: WASH }
}

/** Each destination owns one wash (PLAN-DAYLIGHT 1). */
export const DEST_WASH = { stories: 'tide', map: 'azure', new: 'fizz', family: 'lime', you: 'zest' }

/** Day colours for routes and day chips, in turn. */
export const DAY_WASHES = ['azure', 'fizz', 'lime', 'zest', 'violet', 'tide', 'sun']

/** Category dots. Keys are the app's stored category values. */
export const CATEGORY_WASH = {
  Birthday: 'fizz', Anniversary: 'violet', Vacation: 'azure', 'Family Gathering': 'zest',
  Holiday: 'sun', Project: 'lime', 'Daily Life': 'tide', Milestone: 'violet',
}

export const FONT = {
  ui: "'OFSL Bricolage', 'OFSL Bricolage Fallback', system-ui, -apple-system, 'Segoe UI', sans-serif",
  story: "'OFSL Literata', 'OFSL Literata Fallback', Georgia, 'Times New Roman', serif",
  mono: "'OFSL DM Mono', 'OFSL DM Mono Fallback', ui-monospace, 'SF Mono', Menlo, monospace",
}

export const RADIUS = { button: 14, card: 20, readout: 12, sticker: 6, sheet: 24, pill: 999 }
export const SHADOW = { sm: '3px 3px 0 #101B3B', md: '4px 4px 0 #101B3B', lg: '6px 6px 0 #101B3B' }
export const LAYOUT = { bar: 64, barPhone: 52, tab: 64, target: 44, gutterPhone: 16, desktopFrom: 900, max: 1240 }
export const MOTION = { dur: 200, ease: 'cubic-bezier(0.16, 1, 0.3, 1)', pop: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }

/** docs/app/tokens.json for the iOS port (scripts/daylight/check-contrast.mjs --write-json writes it). */
export function tokensJson() {
  return {
    note: 'Generated from frontend/src/daylight/styles/tokens.js. Daylight design tokens for the web app and the iOS port. color and wash are the light scheme; colorDark and washDark the dark one (text on a wash is onWash in both).',
    color: COLOR,
    colorDark: COLOR_DARK,
    wash: WASH,
    washDark: WASH_DARK,
    destination: DEST_WASH,
    days: DAY_WASHES,
    category: CATEGORY_WASH,
    font: FONT,
    radius: RADIUS,
    shadow: SHADOW,
    layout: LAYOUT,
    motion: MOTION,
  }
}

/** Deterministic wash for a person or anything with a stable key. */
export function washFor(key) {
  const s = String(key || '')
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return WASH_NAMES[h % WASH_NAMES.length]
}
