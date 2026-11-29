// The account kit sheet (rails, round/account-1). ?only=kit in sample and dev builds: every
// part an account page is built from, with its states, so the next batches can see them. The
// overlap sweep shoots it as the `account-kit` scene (scripts/daylight/scenes/example.mjs).
import { useState } from 'react'
import { Button, Segmented, Switch } from '../../ui/index.js'
import { AccountPage, LoadError, Row, Section } from '../index.js'

export default function KitSheet() {
  const [on, setOn] = useState({ stories: true, comments: false, digest: true })
  const [retrying, setRetrying] = useState(false)
  const [look, setLook] = useState('system')
  const flip = (k) => (v) => setOn((o) => ({ ...o, [k]: v }))
  const retry = () => {
    setRetrying(true)
    setTimeout(() => setRetrying(false), 1200)
  }
  return (
    <AccountPage title="Account kit" lead="AccountPage, Section, Row, LoadError and Switch: what every account page is built from. The title is the page's label in the You menu, word for word.">
      <Section title="Rows with a switch" note="The row's label names the switch; the note describes it.">
        <Row label="New-story emails" note="When someone you follow posts a story." control={<Switch checked={on.stories} onChange={flip('stories')} />} />
        <Row label="Comments on your stories" control={<Switch checked={on.comments} onChange={flip('comments')} />} />
        <Row
          label="A label long enough to wrap onto a second line on a narrow phone"
          note="And a note that wraps too, so the switch is seen staying on the right of the words."
          control={<Switch checked={on.digest} onChange={flip('digest')} />}
        />
        <Row label="Switched off by the account" note="A disabled switch." control={<Switch checked={false} disabled onChange={() => {}} />} />
        <Row
          label="A save that failed"
          note="The switch went back; the row says why."
          control={<Switch checked={false} onChange={() => {}} />}
          error="That did not save. Try again."
        />
      </Section>

      <Section title="Rows with other controls">
        <Row label="Appearance" note="A wide control wraps under the words on a phone." control={<Segmented size="sm" label="Appearance" value={look} onChange={setLook} options={[{ value: 'system', label: 'System' }, { value: 'light', label: 'Light' }, { value: 'dark', label: 'Dark' }]} />} />
        <Row label="Billing history" note="Sent to your email address." control={<Button variant="ghost" size="sm">Email it</Button>} />
        <Row label="Edit profile" note="Name, photo and bio" to="/feed?only=kit" />
        <Row label="Plan and billing" to="/feed?only=kit" />
      </Section>

      <Section title="A load that failed" note="Never an empty list: say so, with Try again." bare>
        <LoadError title="Your payments did not load." onRetry={retry} retrying={retrying} />
      </Section>

      <Section title="Switches alone" note="A 44px hit area around a 48x28 track. On its own, a switch needs a label.">
        <Row label="Off" control={<Switch checked={false} onChange={() => {}} />} />
        <Row label="On" control={<Switch checked onChange={() => {}} />} />
      </Section>
    </AccountPage>
  )
}
