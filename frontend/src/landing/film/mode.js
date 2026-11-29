// Whether the film pins or leaves its posters standing (owner: film). Pure, so it can be tested
// in node (mode.test.js); Film.jsx feeds it the screen.
//
// The film pins only on a screen tall enough to hold a chapter: below these heights the posters
// stand, each one scrolling (stage.module.css draws a phone's poster at a full phone's height).
// A phone needs more height than a wider screen: its copy and readouts sit above and below the
// art instead of beside it. Keep in step with the first-paint queries in hero.module.css and
// crowd.module.css (min-height: 650px / 560px with min-width: 700px).
export const MIN_H = 560
export const MIN_H_PHONE = 650

/**
 * @param {{ width: number, height: number, reduced?: boolean, poster?: boolean }} screen
 *   width: the window's width. height: the SMALL viewport's height (100svh, the height with the
 *   browser's toolbar showing), which is what the pinned stage is sized by (--sh) and which does
 *   not change when a phone's toolbar slides away or comes back. reduced: prefers-reduced-motion.
 *   poster: posters asked for (the dev ?film=poster switch).
 */
export function canPinAt({ width, height, reduced = false, poster = false }) {
  if (reduced || poster) return false
  return height >= (width < 700 ? MIN_H_PHONE : MIN_H)
}
