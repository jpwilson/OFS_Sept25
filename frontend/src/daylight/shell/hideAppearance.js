// TEMPORARY, with ui/Root.jsx's light lock (until the new look has its own dark mode): the
// classic Settings page (pages/Preferences.jsx) opens on its Appearance tab, a Dark/Light
// choice that has no effect in the new look, and offers a Push Notifications tab that only
// says "Coming soon". While the new look shows /settings, hide those tabs and open the next
// one instead. Preferences.jsx is classic code and stays untouched, so this finds the tabs by
// their words in the page's tab row, never by a hashed class name.
import { useLayoutEffect } from 'react'

const HIDDEN = ['Appearance', 'Push Notifications']
const hidden = (el) => HIDDEN.includes(el.textContent.trim())

function tidy(main) {
  for (const tab of main.querySelectorAll('button')) {
    if (!hidden(tab)) continue
    const others = [...(tab.parentElement?.children || [])].filter((x) => x !== tab && x.tagName === 'BUTTON')
    if (!others.length) continue // not the tab row
    if (tab.style.display !== 'none') tab.style.display = 'none'
    // the selected tab carries one class more than the rest (navItem + activeNavItem)
    const selected = others.every((o) => tab.classList.length > o.classList.length)
    if (selected) others.find((o) => !hidden(o))?.click()
  }
}

/** While `on`, keep the Appearance and Push Notifications tabs of the classic Settings page hidden and unselected. */
export function useHideAppearance(on) {
  useLayoutEffect(() => {
    if (!on) return
    const main = document.getElementById('ofsa-main')
    if (!main || typeof MutationObserver === 'undefined') return
    tidy(main)
    const mo = new MutationObserver(() => tidy(main))
    mo.observe(main, { childList: true, subtree: true })
    return () => mo.disconnect()
  }, [on])
}
