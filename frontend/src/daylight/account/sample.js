// The account pages' extension of the sample backend (rails, round/account-1). Asked before
// the core answers; see dev/sampleApi.js. Pure: no browser or Node globals.
//
// Each account batch keeps its answers in its own file, account/sample/<area>.js, exporting
// answer(req, state, helpers) -> {status, json} | undefined, with the same contract as any
// <pkg>/sample.js. They are asked in file-name order; the first answer wins. Keep what you
// change in memory under state.account.<area>, so GET /__fx/reset puts it back.
//
// To prove an error state: GET /__fx/fail?path=/stripe/payment-history makes that route answer
// 500 until /__fx/reset (scripts/daylight/vite-seam.mjs); a scene's `fail` list does the same
// for one page only (scripts/daylight/harness.mjs).
const AREAS = Object.entries(import.meta.glob('./sample/*.js', { eager: true }))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, m]) => m)
  .filter((m) => typeof m.answer === 'function')

export async function answer(req, state, helpers) {
  for (const area of AREAS) {
    const r = await area.answer(req, state, helpers)
    if (r) return r
  }
  return undefined
}
