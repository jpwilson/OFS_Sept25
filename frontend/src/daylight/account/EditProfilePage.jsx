// Edit profile in the new look (owner: the Edit profile batch, round 2; plan B "B11").
// /profile/:username/edit. The title is the words on the profile's own button. No back link
// (plan decision 3); on a phone the tab bar steps aside for the pinned Cancel and Save.
//   Photos     the profile photo (cropped round) and the banner (cropped 3:1), each cropped with
//              components/ImageCropper and uploaded with apiService.uploadImage, as the classic
//              page does; Remove empties the field
//   About you  name and bio: PUT /users/me/profile (users.py update_profile), the same body as
//              the classic page sends ('' clears a photo)
//   Birthday   birthday, birthplace and who sees it: PUT /users/me/family-details, the same
//              call, rules and words as family/BirthdayForm.jsx (never public)
//   Account    the username and email, which cannot be changed here
// Save sends only the part that changed. Every answer is merged into the member AuthContext
// holds ({...user, ...answer}), so nothing it knows (the birthday, the plan) is dropped. A
// failed save says so in the bar and keeps everything typed. Leaving with unsaved changes asks
// first (Cancel, the phone's Back, a link). After a save it goes to your profile.
// The old dark-mode switch is left out: it wrote a classic setting the new look ignores.
// The classic page (pages/EditProfile.jsx) still shows with ?look=classic.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext.jsx'
import apiService from '../../services/api.js'
import { apiFetch } from '../lib/http.js'
import { useChrome } from '../shell/chrome.js'
import { useLeaveGuard } from '../create/useLeaveGuard.js'
import { todayYmd } from '../family/dates.js'
import { Avatar, Button, Dialog, Field, Segmented } from '../ui/index.js'
import { AccountPage, Row, Section } from './index.js'
import s from './EditProfilePage.module.css'

const ImageCropper = lazy(() => import('../../components/ImageCropper.jsx'))

const PROFILE = ['full_name', 'bio', 'avatar_url', 'banner_url']
const BIRTHDAY = ['birth_date', 'birthplace', 'birth_date_visibility']
const BIO_MAX = 500
const WHO = [
  { value: 'relatives', label: 'Your family' },
  { value: 'only_me', label: 'Only you' },
]
const PHOTO = {
  avatar_url: { label: 'Profile photo', aspect: 1, shape: 'round', file: 'profile-photo.jpg' },
  banner_url: { label: 'Banner', aspect: 3, shape: 'rect', file: 'profile-banner.jpg' },
}

const formOf = (u) => ({
  full_name: u?.full_name || '',
  bio: u?.bio || '',
  avatar_url: u?.avatar_url || '',
  banner_url: u?.banner_url || '',
  birth_date: u?.birth_date || '',
  birthplace: u?.birthplace || '',
  birth_date_visibility: u?.birth_date_visibility || 'relatives',
})
// what each part sends, so "changed" compares exactly what a save would store
const profileBody = (f) => ({ full_name: f.full_name.trim(), bio: f.bio, avatar_url: f.avatar_url, banner_url: f.banner_url })
const birthdayBody = (f) => ({ birth_date: f.birth_date || null, birthplace: f.birthplace.trim() || null, birth_date_visibility: f.birth_date_visibility })
const differs = (a, b, keys) => keys.some((k) => a[k] !== b[k])

/** Why a save failed, in a member's words. */
function why(e) {
  if (e?.status === 0) return 'Could not reach Our Family Socials. Check your connection and try again.'
  if (e?.status < 500 && typeof e?.data?.detail === 'string') return e.data.detail
  return 'Something went wrong on our side. Try again in a moment.'
}

function dateProblem(ymd) {
  if (!ymd) return ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return 'Choose the whole date: day, month and year.'
  if (ymd < '1900-01-01' || ymd > todayYmd()) return 'Choose a birthday between 1900 and today.'
  return ''
}

/** One photo's row: its name, Change (or Add) and Remove, and what went wrong with it. */
function PhotoRow({ field, value, busy, disabled, error, onPick, onRemove, note }) {
  const p = PHOTO[field]
  return (
    <Row
      label={p.label}
      note={note}
      error={error}
      control={
        <>
          <Button variant="ghost" size="sm" icon="camera" busy={busy} disabled={disabled} onClick={onPick} data-ui={`edit-${field === 'avatar_url' ? 'photo' : 'banner'}`}>
            {value ? 'Change' : 'Add'}
          </Button>
          {value ? (
            <Button variant="quiet" size="sm" disabled={disabled} onClick={onRemove}>
              Remove
            </Button>
          ) : null}
        </>
      }
    />
  )
}

export default function EditProfilePage() {
  const { user, loading: authLoading, updateUser } = useAuth() || {}
  const navigate = useNavigate()
  const { username } = useParams()
  useChrome({ tabBar: false, footer: false })

  useEffect(() => {
    if (!authLoading && !user) navigate('/login', { replace: true, state: { from: `/profile/${username}/edit` } })
    else if (user && username && username !== user.username) navigate(`/profile/${user.username}/edit`, { replace: true })
  }, [authLoading, user, username, navigate])

  // the form starts from the member once, then is theirs: a refresh of the member never
  // overwrites what they have typed
  const [form, setForm] = useState(null)
  const [base, setBase] = useState(null)
  useEffect(() => {
    if (user && !form) {
      setForm(formOf(user))
      setBase(formOf(user))
    }
  }, [user, form])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [dateError, setDateError] = useState('')
  const [photoErrors, setPhotoErrors] = useState({})
  const [uploading, setUploading] = useState(null) // 'avatar_url' | 'banner_url'
  const [crop, setCrop] = useState(null) // {field, image}
  const [asking, setAsking] = useState(null) // what to do after "Leave", while the dialog asks
  const files = { avatar_url: useRef(null), banner_url: useRef(null) }
  const dateRef = useRef(null)

  const profileChanged = !!form && differs(profileBody(form), profileBody(base), PROFILE)
  const birthdayChanged = !!form && differs(birthdayBody(form), birthdayBody(base), BIRTHDAY)
  const dirty = profileChanged || birthdayChanged

  const toProfile = () => navigate(`/profile/${user.username}`, { replace: true })
  const goBack = () => (window.history.state?.idx > 0 ? navigate(-1) : toProfile())
  const leave = useLeaveGuard({ active: dirty && !saving, onBack: () => setAsking(() => goBack), onLink: (to) => setAsking(() => () => navigate(to)) })
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const set = (k) => (e) => {
    const v = e?.target ? e.target.value : e
    setForm((f) => ({ ...f, [k]: v }))
    setError('')
  }

  // ---- photos
  const pick = (field) => files[field].current?.click()
  const onFile = (field) => (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) return setPhotoErrors((x) => ({ ...x, [field]: 'Choose a photo (JPEG, PNG or HEIC).' }))
    if (file.size > 10 * 1024 * 1024) return setPhotoErrors((x) => ({ ...x, [field]: 'Choose a photo under 10 MB.' }))
    setPhotoErrors((x) => ({ ...x, [field]: '' }))
    const reader = new FileReader()
    reader.onload = () => setCrop({ field, image: reader.result })
    reader.readAsDataURL(file)
  }
  const onCropped = async (blob) => {
    const { field } = crop
    setCrop(null)
    setUploading(field)
    try {
      const data = await apiService.uploadImage(new File([blob], PHOTO[field].file, { type: 'image/jpeg' }))
      const url = data?.url || data?.urls?.medium || data?.urls?.full
      if (!url) throw new Error('No URL returned from upload')
      setForm((f) => ({ ...f, [field]: url }))
      setError('')
    } catch {
      setPhotoErrors((x) => ({ ...x, [field]: 'That photo did not upload. Try it again in a moment.' }))
    } finally {
      setUploading(null)
    }
  }
  const remove = (field) => {
    setPhotoErrors((x) => ({ ...x, [field]: '' }))
    setForm((f) => ({ ...f, [field]: '' }))
  }

  // ---- save
  const save = async (e) => {
    e?.preventDefault()
    if (saving || uploading || !form) return
    const bad = dateProblem(form.birth_date)
    setDateError(bad)
    if (bad) {
      setError('Check your birthday, then save again.')
      dateRef.current?.focus()
      return
    }
    if (!dirty) return toProfile()
    setSaving(true)
    setError('')
    let member = user
    if (profileChanged) {
      try {
        const sent = profileBody(form)
        const answer = await apiFetch('/users/me/profile', { method: 'PUT', body: sent })
        member = { ...member, ...answer }
        updateUser?.(member)
        setBase((b) => ({ ...b, ...sent }))
        setForm((f) => ({ ...f, full_name: sent.full_name }))
      } catch (err) {
        setError(`Your profile did not save. ${why(err)}`)
        setSaving(false)
        return
      }
    }
    if (birthdayChanged) {
      try {
        const answer = await apiFetch('/users/me/family-details', { method: 'PUT', body: birthdayBody(form) })
        const kept = { birth_date: answer.birth_date, birthplace: answer.birthplace, birth_date_visibility: answer.birth_date_visibility }
        member = { ...member, ...kept }
        updateUser?.(member)
      } catch (err) {
        setError(`${profileChanged ? 'Your name, bio and photos are saved, but your birthday did not save.' : 'Your birthday did not save.'} ${why(err)}`)
        setSaving(false)
        return
      }
    }
    leave(toProfile)
  }

  const cancel = () => (dirty ? setAsking(() => goBack) : leave(goBack))
  const confirmLeave = () => {
    const then = asking
    setAsking(null)
    leave(then)
  }

  if (!user || !form) return null

  const busyPhotos = !!uploading || saving
  const name = form.full_name.trim() || user.username
  return (
    <>
      <form onSubmit={save} noValidate className={s.form} data-ui="edit-profile">
        <AccountPage title="Edit profile" className={s.page}>
          <Section title="Photos" note="Your photo shows beside your stories and comments. The banner runs across the top of your profile.">
            <div className={s.preview} data-wash="zest" aria-hidden="true">
              <div className={s.cover}>{form.banner_url ? <img src={form.banner_url} alt="" className={s.coverImg} /> : null}</div>
              <Avatar name={name} src={form.avatar_url || null} size={80} className={s.face} />
            </div>
            <PhotoRow
              field="avatar_url"
              value={form.avatar_url}
              busy={uploading === 'avatar_url'}
              disabled={busyPhotos}
              error={photoErrors.avatar_url}
              note={form.avatar_url ? 'Cropped to a circle' : 'Your initials show until you add one'}
              onPick={() => pick('avatar_url')}
              onRemove={() => remove('avatar_url')}
            />
            <PhotoRow
              field="banner_url"
              value={form.banner_url}
              busy={uploading === 'banner_url'}
              disabled={busyPhotos}
              error={photoErrors.banner_url}
              note="A wide picture, three times as wide as it is tall"
              onPick={() => pick('banner_url')}
              onRemove={() => remove('banner_url')}
            />
          </Section>
          <input ref={files.avatar_url} type="file" accept="image/*" onChange={onFile('avatar_url')} hidden />
          <input ref={files.banner_url} type="file" accept="image/*" onChange={onFile('banner_url')} hidden />

          <Section title="About you">
            <div className={s.fields}>
              <Field label="Name">
                <input type="text" value={form.full_name} onChange={set('full_name')} maxLength={100} autoComplete="name" placeholder="Your full name" data-ui="edit-name" />
              </Field>
              <Field label="Bio" optional hint={`${form.bio.length} of ${BIO_MAX} characters`}>
                <textarea value={form.bio} onChange={set('bio')} maxLength={BIO_MAX} rows={4} placeholder="A line or two for your family" data-ui="edit-bio" />
              </Field>
            </div>
          </Section>

          <Section title="Birthday" note="Never public. Brothers and sisters stand in age order when birthdays are known.">
            <div className={s.fields}>
              <Field label="Birthday" optional error={dateError}>
                <input
                  ref={dateRef}
                  type="date"
                  value={form.birth_date}
                  min="1900-01-01"
                  max={todayYmd()}
                  onChange={(e) => {
                    set('birth_date')(e)
                    setDateError('')
                  }}
                  data-ui="edit-birthday"
                />
              </Field>
              <Field label="Birthplace" optional>
                <input type="text" value={form.birthplace} onChange={set('birthplace')} maxLength={120} autoComplete="off" placeholder="Town or city" data-ui="edit-birthplace" />
              </Field>
              <div className={s.group}>
                <span className={s.legend}>Who sees it</span>
                <Segmented label="Who sees your birthday" value={form.birth_date_visibility} onChange={set('birth_date_visibility')} options={WHO} full />
              </div>
              {form.birth_date || form.birthplace ? (
                <Button
                  variant="quiet"
                  size="sm"
                  className={s.clear}
                  onClick={() => {
                    setForm((f) => ({ ...f, birth_date: '', birthplace: '' }))
                    setDateError('')
                  }}
                  data-ui="edit-birthday-clear"
                >
                  Clear your birthday
                </Button>
              ) : null}
            </div>
          </Section>

          <Section title="Account" note="These can't be changed here.">
            <Row label="Username" note={<span className={s.wrap}>@{user.username}</span>} />
            {user.email ? <Row label="Email" note={<span className={s.wrap}>{user.email}</span>} /> : null}
          </Section>
        </AccountPage>

        <div className={s.bar} data-ui="edit-profile-bar">
          <div className={s.barIn}>
            {error ? (
              <p className={s.error} role="alert" data-ui="edit-profile-error">
                {error}
              </p>
            ) : uploading ? (
              <p className={s.status} role="status">
                Uploading your {uploading === 'avatar_url' ? 'photo' : 'banner'}…
              </p>
            ) : null}
            <div className={s.actions}>
              <Button variant="ghost" onClick={cancel} disabled={saving} className={s.act}>
                Cancel
              </Button>
              <Button type="submit" busy={saving} disabled={!!uploading} className={s.act} data-ui="edit-profile-save">
                {saving ? 'Saving' : 'Save'}
              </Button>
            </div>
          </div>
        </div>
      </form>

      <Dialog
        open={!!asking}
        onClose={() => setAsking(null)}
        title="Leave without saving?"
        actions={
          <>
            <Button variant="ghost" onClick={() => setAsking(null)}>
              Keep editing
            </Button>
            <Button variant="danger" onClick={confirmLeave} data-ui="edit-profile-leave">
              Leave
            </Button>
          </>
        }
      >
        <p className={s.dialogText}>The changes you made to your profile will be lost.</p>
      </Dialog>

      {crop
        ? createPortal(
            <Suspense fallback={null}>
              <ImageCropper image={crop.image} aspect={PHOTO[crop.field].aspect} shape={PHOTO[crop.field].shape} onComplete={onCropped} onCancel={() => setCrop(null)} />
            </Suspense>,
            document.body,
          )
        : null}
    </>
  )
}
