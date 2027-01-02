// The story maker (owner: CREATE): one plain object that takes photos, and what the author
// said about them, to a saved draft. It lives outside React so StrictMode and re-renders
// never start a job twice; the page reads it with useMaker(maker) (useSyncExternalStore).
//
// Endpoints: POST /upload, GET /geocoding/reverse and /search, POST /admin/ai/transcribe and
// /admin/ai/generate-story, POST /events (always a draft), GET /tag-profiles/mine,
// POST /events/{id}/tags. Publishing happens on the story's own page (story/DraftBar.jsx).
import { useSyncExternalStore } from 'react'
import apiService from '../../services/api.js'
import { apiFetch, HttpError } from '../lib/http.js'
import { FACTS } from '../../landing/content/facts.js'
import { isLatLng } from '../lib/geo.js'
import { buildDraft, withStops } from './draft.js'
import { writeRequest, finalizeStoryHtml, composeEvent, normalizeMediaUrl, leadHtml, placesInText } from './compose.js'

const AI_PER_DAY = Number(FACTS.aiPerDay.value) // stories a day, DAILY_LIMIT in backend/app/api/ai_creator.py (voice notes are counted apart)
const UPLOADS_AT_ONCE = 4
const GEOCODE_GAP_MS = 1100 // Nominatim allows one request a second (the pace SmartImport.jsx:163-182 keeps)
const UPLOAD_EDGE = 2048
const WRITE_TIMEOUT_MS = 150000

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** One AI failure, as the person should read it. */
export function aiFailure(e) {
  if (e instanceof HttpError) {
    if (e.status === 429) return { kind: 'limit', message: /voice/i.test(e.message) ? 'You have used all of today\'s voice notes.' : `The AI has written ${AI_PER_DAY} stories for you today, which is the limit.` }
    if (e.status === 403) return { kind: 'noaccess', message: 'AI writing and voice notes need Pro or the free trial.' }
    if (e.status === 0) return { kind: 'failed', message: e.message }
    return { kind: 'failed', message: apiService.friendlyAIError(e.data?.detail || e.message) }
  }
  if (e?.name === 'AbortError') return { kind: 'failed', message: 'The writing took too long, so we stopped it.' }
  return { kind: 'failed', message: 'Something went wrong. Please try again.' }
}
const isLimit = (e) => e instanceof HttpError && e.status === 403 && /limit/i.test(e.message)

// ---------------------------------------------------------------- places
const NAME_KEYS = ['tourism', 'attraction', 'natural', 'leisure', 'historic', 'amenity', 'building', 'water', 'place', 'hamlet', 'village', 'town', 'city', 'suburb', 'road']
export function placeName(r) {
  const a = r?.address || {}
  for (const k of NAME_KEYS) if (a[k]) return String(a[k])
  return r?.name ? String(r.name).split(',')[0].trim() || null : null
}
const townOf = (a = {}) => a.city || a.town || a.village || null
/** The story's place from its stops' addresses: a town most stops share, else the state. */
export function areaOf(results, total = results.length) {
  const rs = results.filter(Boolean)
  if (!rs.length) return null
  const count = new Map()
  for (const r of rs) {
    const t = townOf(r.address)
    if (t) count.set(t, (count.get(t) || 0) + 1)
  }
  const [town, n] = [...count.entries()].sort((a, b) => b[1] - a[1])[0] || []
  const state = rs.map((r) => r.address?.state).find(Boolean)
  const county = rs.map((r) => r.address?.county).find(Boolean)
  const country = rs.map((r) => r.address?.country).find(Boolean)
  if (town && n >= Math.ceil(Math.max(total, rs.length) / 2)) return { short: town, label: [town, state || country].filter(Boolean).join(', ') }
  if (state) return { short: state, label: [county, state].filter(Boolean).join(', ') }
  if (country) return { short: country, label: country }
  const first = placeName(rs[0])
  return first ? { short: first, label: first } : null
}

// ---------------------------------------------------------------- uploads
async function prepareUpload(photo) {
  const f = photo.file
  if (photo.heic) return null // api.js converts HEIC in the browser and routes it to R2
  const big = (photo.w && Math.max(photo.w, photo.h) > UPLOAD_EDGE) || f.size > 3.5 * 1024 * 1024
  if (!big || typeof createImageBitmap !== 'function') return f
  try {
    const bmp = await createImageBitmap(f)
    const scale = Math.min(1, UPLOAD_EDGE / Math.max(bmp.width, bmp.height))
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    canvas.getContext('2d').drawImage(bmp, 0, 0, w, h)
    bmp.close?.()
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.86))
    if (!blob) return f
    return new File([blob], f.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return f
  }
}

async function uploadOne(photo) {
  const prepared = await prepareUpload(photo)
  if (!prepared) {
    const r = await apiService.uploadImage(photo.file)
    return r.url
  }
  const fd = new FormData()
  fd.append('file', prepared, prepared.name || 'photo.jpg')
  const r = await apiFetch('/upload', { method: 'POST', body: fd })
  return r.url || r.urls?.medium
}

/** Names said at the top of what someone said ("Leo") matched to the author's own tag profiles, when only one fits. */
export function profilesNamed(names, profiles) {
  const plain = (v) => String(v || '').trim().toLowerCase()
  const found = new Map()
  for (const n of (names || []).map(plain).filter(Boolean)) {
    const whole = profiles.filter((p) => plain(p.name) === n)
    const hits = whole.length ? whole : profiles.filter((p) => plain(p.name).split(/\s+/)[0] === n)
    if (hits.length === 1) found.set(hits[0].id, { kind: 'profile', id: hits[0].id })
  }
  return [...found.values()]
}

// ---------------------------------------------------------------- the maker
// Photos in, a saved draft out. start() reads the photos and begins uploading and naming
// places while the person talks or types; make() does the rest in one go.
//   state.phase  'idle' | 'reading' | 'ready' | 'nophotos'
//   state.make   {state: 'idle' | 'working' | 'stuck' | 'done', step, problem, error, result}
//     step:    'listening' | 'uploads' | 'places' | 'writing' | 'saving'
//     problem: 'voice' | 'uploads' | 'save'       what a stuck run needs the person to decide
//     result:  {event, note, ai}
export class StoryMaker {
  constructor({ author, canUseAI }) {
    this.author = author
    this.canUseAI = canUseAI
    this.listeners = new Set()
    this.dead = false
    this.state = {
      phase: 'idle', read: { done: 0, total: 0 },
      draft: null, uploads: {}, area: null,
      make: { state: 'idle', step: null, problem: null, error: null, result: null },
    }
    this.words = ''
    this.recording = null
    this.ai = undefined // undefined: not asked yet; null: asked, nothing usable came back
    this.subscribe = this.subscribe.bind(this)
    this.getState = this.getState.bind(this)
  }

  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  getState() { return this.state }
  set(patch) {
    if (this.dead) return
    this.state = { ...this.state, ...(typeof patch === 'function' ? patch(this.state) : patch) }
    for (const fn of this.listeners) fn()
  }
  setMake(patch) { this.set((s) => ({ make: { ...s.make, ...patch } })) }
  destroy() {
    this.dead = true
    for (const p of this.state.draft?.photos || []) if (p.url) URL.revokeObjectURL(p.url)
  }

  // ------------------------------------------------------------ 1. read the photos, start the slow parts
  async start(files, { metaOf } = {}) {
    this.set({ phase: 'reading', read: { done: 0, total: files.length } })
    const draft = await buildDraft(files, { metaOf, onProgress: (done, total) => this.set({ read: { done, total } }) })
    if (this.dead) return
    if (!draft.photos.length) { this.set({ phase: 'nophotos', draft }); return }
    this.set({ phase: 'ready', draft, uploads: Object.fromEntries(draft.photos.map((p) => [p.id, { state: 'queued', url: null }])) })
    this.uploading = this.runUploads()
    this.naming = this.runPlaces()
  }

  // ------------------------------------------------------------ uploads, four at a time
  async runUploads() {
    const next = () => this.state.draft.photos.find((p) => this.state.uploads[p.id]?.state === 'queued')
    await Promise.all(Array.from({ length: UPLOADS_AT_ONCE }, async () => {
      for (let p = next(); p && !this.dead; p = next()) {
        this.setUpload(p.id, { state: 'uploading' })
        let url = null
        for (let attempt = 0; attempt < 2 && !url && !this.dead; attempt++) {
          if (attempt) await sleep(1500)
          url = await uploadOne(p).catch(() => null)
        }
        this.setUpload(p.id, url ? { state: 'done', url } : { state: 'failed' })
      }
    }))
  }
  setUpload(id, patch) { this.set((s) => ({ uploads: { ...s.uploads, [id]: { ...s.uploads[id], ...patch } } })) }
  uploaded() {
    return Object.fromEntries(Object.entries(this.state.uploads).filter(([, u]) => u.state === 'done').map(([k, u]) => [k, u.url]))
  }
  uploadCounts() {
    const us = Object.values(this.state.uploads)
    return { total: us.length, done: us.filter((u) => u.state === 'done').length, failed: us.filter((u) => u.state === 'failed').length }
  }

  // ------------------------------------------------------------ place names, one per stop, 1.1s apart
  async runPlaces() {
    const results = []
    const stops = this.state.draft.stops
    for (let i = 0; i < stops.length && !this.dead; i++) {
      if (i) await sleep(GEOCODE_GAP_MS)
      const s = stops[i]
      const r = await apiFetch('/geocoding/reverse', { query: { latitude: s.lat.toFixed(6), longitude: s.lng.toFixed(6) } }).catch(() => null)
      if (this.dead) return
      results[i] = r
      this.set((st) => {
        const named = st.draft.stops.map((x) => (x.id === s.id ? { ...x, name: placeName(r) || null, area: r?.address || null } : x))
        const area = areaOf(results, stops.length)
        return { draft: withStops(st.draft, named, area), area }
      })
    }
  }
  /** Where a place the author named is: {name, lat, lng}, or null. Calls are spaced as above. */
  async findPlace(query) {
    const wait = GEOCODE_GAP_MS - (Date.now() - (this.lastSearch || 0))
    if (wait > 0) await sleep(wait)
    this.lastSearch = Date.now()
    const hit = (await apiFetch('/geocoding/search', { query: { query, limit: 1 } }).catch(() => null))?.[0]
    return hit && isLatLng(hit.latitude, hit.longitude) ? { lat: +hit.latitude, lng: +hit.longitude } : null
  }

  // ------------------------------------------------------------ 2. make the story
  /** One of: {recording}, {text}, or nothing (just the photos). Ends saved as a draft, or stuck with a question. */
  make({ recording = null, text = '' } = {}) {
    this.recording = recording
    this.words = String(text || '').trim()
    return this.run()
  }
  /** Carry on after a stuck run. skip: go on without what failed. */
  async resume({ skip = false, text = null } = {}) {
    const { problem } = this.state.make
    if (problem === 'voice') {
      if (text != null) this.words = String(text).trim()
      if (skip || text != null) this.recording = null
    }
    if (problem === 'uploads') {
      if (skip) this.withoutFailed = true
      else {
        this.set((s) => ({ uploads: Object.fromEntries(Object.entries(s.uploads).map(([k, u]) => [k, u.state === 'failed' ? { ...u, state: 'queued' } : u])) }))
        this.uploading = this.runUploads()
      }
    }
    return this.run()
  }
  stuck(problem, error) { this.setMake({ state: 'stuck', problem, error }) }

  async run() {
    if (this.state.make.state === 'working' || this.state.make.state === 'done') return
    this.setMake({ state: 'working', step: this.recording ? 'listening' : 'uploads', problem: null, error: null })

    if (this.recording) {
      try {
        this.words = await this.listen(this.recording)
        this.recording = null
      } catch (e) {
        this.stuck('voice', aiFailure(e).message)
        return
      }
    }
    this.setMake({ step: 'uploads' })
    await this.uploading
    if (this.dead) return
    const counts = this.uploadCounts()
    if (!counts.done || (counts.failed && !this.withoutFailed)) { this.stuck('uploads', null); return }

    this.setMake({ step: 'places' })
    await this.naming
    if (this.dead) return

    if (this.ai === undefined) this.ai = await this.write() // once: trying the save again must not write it again
    if (this.dead) return
    this.setMake({ step: 'saving' })
    try {
      const event = await this.save()
      this.setMake({ state: 'done', result: { event, ai: !!this.ai, note: this.note() } })
    } catch (e) {
      this.stuck('save', isLimit(e)
        ? 'Your trial has reached its number of stories, so this one could not be saved. Upgrade to keep going.'
        : e?.message || 'The story did not save.')
    }
  }

  async listen(rec) {
    const fd = new FormData()
    fd.append('file', rec.blob, rec.fileName)
    const r = await apiFetch('/admin/ai/transcribe', { method: 'POST', body: fd })
    const text = String(r?.text || '').trim()
    if (!text) throw new HttpError(0, { detail: 'We could not hear any words in that recording.' })
    return text
  }

  /** The write-up, its places found on the map. null when there is none: the photos and the author's words still make a story. */
  async write() {
    if (!this.canUseAI) return null
    this.setMake({ step: 'writing' })
    const uploaded = this.uploaded()
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), WRITE_TIMEOUT_MS)
    let ai
    try {
      ai = await apiFetch('/admin/ai/generate-story', { method: 'POST', body: writeRequest(this.state.draft, { uploaded, author: this.author, words: this.words }), signal: ctl.signal })
    } catch (e) {
      this.writeError = aiFailure(e)
      return null
    } finally {
      clearTimeout(t)
    }
    const byUrl = new Map(Object.entries(uploaded).map(([id, url]) => [normalizeMediaUrl(url), id]))
    const written = finalizeStoryHtml(ai.story_html, this.state.draft, (u) => byUrl.get(normalizeMediaUrl(u)) || null, ai.photo_captions)
    const spoken = await placesInText(written.html, (q) => this.findPlace(q))
    written.html = spoken.html
    let at = spoken.stops[0] || null
    if (!at && !this.state.draft.centroid && ai.location_name) at = await this.findPlace(ai.location_name)
    return { written, at, stops: spoken.stops.length, title: ai.suggested_title, category: ai.suggested_category, place: ai.location_name || spoken.stops[0]?.name || null, date: ai.date || null, people: ai.people || [] }
  }

  async save() {
    const { draft } = this.state
    const ai = this.ai
    const day = ai?.date ? `${ai.date}T12:00:00` : null
    const start = draft.start || day || `${new Date().toLocaleDateString('sv')}T12:00:00`
    const { eventData } = composeEvent(draft, ai?.written || null, {
      uploaded: this.uploaded(), lead: leadHtml([this.words]),
      title: ai?.title, category: ai?.category, start, place: draft.place ?? ai?.place, at: ai?.at, stops: ai?.stops,
    })
    const event = await apiFetch('/events', { method: 'POST', query: { is_published: false }, body: eventData })
    // People from the author's own list only: tagging a member would send them a request about a draft
    if (ai?.people.length) {
      try {
        const tags = profilesNamed(ai.people, (await apiFetch('/tag-profiles/mine')) || []).map((p) => ({ profile_id: p.id }))
        if (tags.length) await apiFetch(`/events/${event.id}/tags`, { method: 'POST', body: { tags } })
      } catch { /* the story is saved; people can be added in Edit */ }
    }
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('ofs:stories-changed')) // the feed's cached lists go stale
    return event
  }
  /** What the author should know about this draft, in a sentence or two. */
  note() {
    const out = []
    const { failed } = this.uploadCounts()
    if (this.writeError) out.push(`${this.writeError.kind === 'limit' ? this.writeError.message : 'The AI could not write it this time.'} Your photos${this.words ? ' and words' : ''} are all here.`)
    if (failed) out.push(`${failed} ${failed === 1 ? 'photo' : 'photos'} did not upload.`)
    if (!this.state.draft.start && !this.ai?.date) out.push("The photos have no date, so it says today. You can change it in Edit.")
    return out.join(' ') || null
  }
}

export function useMaker(maker) {
  return useSyncExternalStore(maker.subscribe, maker.getState, maker.getState)
}
