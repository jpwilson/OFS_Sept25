// The Appearance section of Settings: System, Light or Dark (owner: the dark core, PLAN.md
// decision 4). The choice is kept on this device (lib/scheme.js, localStorage['ofs.theme'])
// and applies at once. It renders nothing while dark mode is switched off (SCHEME_ON false and
// no ?scheme= on this device), so the Settings page can include it from the start:
//   import { Appearance } from './Appearance.jsx'   ...   <Appearance />
import { Segmented } from '../ui/Segmented.jsx'
import { useScheme } from '../lib/scheme.js'
import { Section } from './Section.jsx'
import { Row } from './Row.jsx'

const OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

export function Appearance() {
  const { pref, on, setPref } = useScheme()
  if (!on) return null
  return (
    <Section title="Appearance">
      <Row
        label="Light or dark"
        note="System follows your phone. Saved on this device."
        control={<Segmented size="sm" label="Light or dark" value={pref} onChange={setPref} options={OPTIONS} />}
      />
    </Section>
  )
}
