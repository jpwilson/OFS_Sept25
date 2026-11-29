// A tag's own page: someone without an account, or a pet. /tag-profile/:profileId
// Fixed in place in round 2 (the Tags batch, plan B "B7"; phone review items 29 and 101):
//   - names and "'s" are one string (daylight/family/words.js possessive), never "Hartley 's";
//   - story titles are clamped by CSS, never cut by a word or character count;
//   - "stories", not "events"; no back link, except "Back to your family tree" when the page
//     was opened from the tree (daylight/family/fromTree.js, or ?from=tree);
//   - Edit is the Tags page's sheet (daylight/account/TagsPage.jsx TagSheet: the family
//     tree's TagForm and actions), loaded only when it opens; Delete is in it.
// The claim ("This is me") and relationship-request flows are the same calls as before.
import { lazy, Suspense, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { useParams, useLocation, useNavigate, useSearchParams, Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useToast } from '../components/Toast'
import api from '../services/api'
import { getImageUrl } from '../utils/cloudinaryUrl'
import { FROM_TREE } from '../daylight/family/fromTree.js'
import { possessive, inSentence } from '../daylight/family/words.js'
import { overlayRoot } from '../daylight/ui/overlay.js'
import styles from './TagProfilePage.module.css'

const TagSheet = lazy(() => import('../daylight/account/TagsPage.jsx').then((m) => ({ default: m.TagSheet })))

const RELATIONSHIP_OPTIONS = [
  'wife', 'husband', 'daughter', 'son', 'mother', 'father',
  'sister', 'brother', 'grandmother', 'grandfather',
  'granddaughter', 'grandson', 'aunt', 'uncle', 'niece', 'nephew',
  'cousin', 'mother-in-law', 'father-in-law', 'daughter-in-law',
  'son-in-law', 'sister-in-law', 'brother-in-law',
  'stepmother', 'stepfather', 'stepdaughter', 'stepson',
  'friend', 'pet', 'pet owner', 'other'
]
// backend/app/api/tag_profiles.py CREATOR_PROPOSAL_PREFIX: a link the creator proposed to you
const CREATOR_PROPOSAL_PREFIX = 'Proposed by '
// GET /tag-profiles/{id}/events answers 20 at most (api.getTagProfileEvents' default limit)
const STORIES_ASKED = 20
const optionLabel = (rel) => rel.charAt(0).toUpperCase() + rel.slice(1)
const firstOf = (name) => String(name || '').trim().split(/\s+/)[0] || ''
const initialsOf = (name) => String(name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() || '').join('') || '?'

/** "Aug 8, 2026" from the server's naive ISO date. */
function shortDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * The small questions open over everything, the tab bar included: in the new look inside its
 * overlay layer (so the Daylight tokens apply), with ?look=classic on <body>.
 */
function Modal({ onClose, labelledBy, ui, children }) {
  const host = document.documentElement.classList.contains('ofsa-on') ? overlayRoot() : document.body
  return createPortal(
    <div className={`${styles.vars} ${styles.modalOverlay}`} onClick={onClose}>
      <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby={labelledBy} onClick={e => e.stopPropagation()} data-ui={ui}>
        {children}
      </div>
    </div>,
    host,
  )
}

const CLAIM_WORDS = {
  pending: 'Your request is waiting',
  approved: 'Your request was accepted',
  rejected: 'Your request was declined',
}

function TagProfilePage() {
  const { profileId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  // opened from the family tree (a tag's sheet there): Back returns to it
  const fromTree = location.state?.from === FROM_TREE.from || params.get('from') === 'tree'
  const { user } = useAuth()
  const { showToast } = useToast()
  const [profile, setProfile] = useState(null)
  const [events, setEvents] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [showClaimModal, setShowClaimModal] = useState(false)
  const [claimMessage, setClaimMessage] = useState('')
  const [claimSubmitting, setClaimSubmitting] = useState(false)
  const [existingClaim, setExistingClaim] = useState(null)

  // Edit (the Tags page's sheet)
  const [editing, setEditing] = useState(false)
  const [sheetMounted, setSheetMounted] = useState(false)

  // Add relationship state (for owner)
  const [showAddRelModal, setShowAddRelModal] = useState(false)
  const [addRelUserId, setAddRelUserId] = useState('')
  const [addRelType, setAddRelType] = useState('')
  const [addRelSubmitting, setAddRelSubmitting] = useState(false)
  const [followingUsers, setFollowingUsers] = useState([])

  // Request relationship state (for non-owners)
  const [showRequestRelModal, setShowRequestRelModal] = useState(false)
  const [requestRelType, setRequestRelType] = useState('')
  const [requestRelMessage, setRequestRelMessage] = useState('')
  const [requestRelSubmitting, setRequestRelSubmitting] = useState(false)
  const [existingRelRequest, setExistingRelRequest] = useState(null)

  useEffect(() => {
    setLoading(true)
    setError(null)
    loadProfile()
    loadEvents()
    if (user) {
      checkExistingClaim()
      checkExistingRelRequest()
    }
  }, [profileId, user])

  async function loadProfile() {
    try {
      const data = await api.getTagProfile(profileId)
      if (!data) {
        setError('notfound')
      } else {
        setProfile(data)
      }
    } catch (err) {
      setError('failed')
    }
  }

  async function loadEvents() {
    try {
      const data = await api.getTagProfileEvents(profileId)
      setEvents(Array.isArray(data) ? data : [])
    } catch (err) {
      console.error('Failed to load stories:', err)
    } finally {
      setLoading(false)
    }
  }

  async function checkExistingClaim() {
    try {
      const claims = await api.getSentTagProfileClaims()
      const myClaim = claims.find(c => c.tag_profile_id === parseInt(profileId))
      setExistingClaim(myClaim || null)
    } catch (err) {
      console.error('Failed to check existing claims:', err)
    }
  }

  async function checkExistingRelRequest() {
    try {
      const requests = await api.getSentTagProfileRelationshipRequests()
      const myRequest = requests.find(r => r.tag_profile_id === parseInt(profileId) && r.status === 'pending')
      setExistingRelRequest(myRequest || null)
    } catch (err) {
      console.error('Failed to check existing relationship requests:', err)
    }
  }

  async function loadFollowingUsers() {
    try {
      const following = await api.getFollowing(user.id)
      setFollowingUsers(following)
    } catch (err) {
      console.error('Failed to load following users:', err)
    }
  }

  async function handleAddRelationship() {
    if (addRelSubmitting || !addRelUserId || !addRelType) return
    setAddRelSubmitting(true)
    try {
      const result = await api.addTagProfileRelationship(profileId, parseInt(addRelUserId), addRelType)
      await loadProfile()
      setShowAddRelModal(false)
      setAddRelUserId('')
      setAddRelType('')
      // Check if it was a direct add (id > 0) or a request (id = 0, pending approval)
      if (result.id === 0 || result.relationship_type?.includes('pending')) {
        showToast('Sent. They confirm, then the link shows here.', 'success')
      } else {
        showToast('Linked.', 'success')
      }
    } catch (err) {
      showToast(err.message || "That didn't save. Try again in a moment.", 'error')
    } finally {
      setAddRelSubmitting(false)
    }
  }

  async function handleRemoveRelationship(rel) {
    const who = rel.display_name || rel.username
    if (!window.confirm(`Remove ${possessive(firstOf(profile.name))} link to ${who}?`)) return
    try {
      await api.removeTagProfileRelationship(profileId, rel.id)
      await loadProfile()
      showToast('The link is removed.', 'success')
    } catch (err) {
      showToast(err.message || "That didn't remove. Try again in a moment.", 'error')
    }
  }

  async function handleRequestRelationship() {
    if (requestRelSubmitting || !requestRelType) return
    setRequestRelSubmitting(true)
    try {
      const request = await api.requestTagProfileRelationship(profileId, requestRelType, requestRelMessage || null)
      setExistingRelRequest(request)
      setShowRequestRelModal(false)
      setRequestRelType('')
      setRequestRelMessage('')
      showToast('Sent.', 'success')
    } catch (err) {
      showToast(err.message || "That didn't send. Try again in a moment.", 'error')
    } finally {
      setRequestRelSubmitting(false)
    }
  }

  function openAddRelModal() {
    loadFollowingUsers()
    setShowAddRelModal(true)
  }

  async function handleSubmitClaim() {
    if (claimSubmitting) return
    setClaimSubmitting(true)
    try {
      const claim = await api.claimTagProfile(profileId, claimMessage || null)
      setExistingClaim(claim)
      setShowClaimModal(false)
      setClaimMessage('')
      showToast('Sent.', 'success')
    } catch (err) {
      showToast(err.message || "That didn't send. Try again in a moment.", 'error')
    } finally {
      setClaimSubmitting(false)
    }
  }

  function openEdit() {
    setSheetMounted(true)
    setEditing(true)
  }

  const back = fromTree ? (
    <button
      type="button"
      className={styles.back}
      onClick={() => (location.state?.from === FROM_TREE.from && window.history.length > 1 ? navigate(-1) : navigate('/family-tree'))}
      data-ui="back-to-tree"
    >
      <span aria-hidden="true">←</span> Back to your family tree
    </button>
  ) : null

  if (loading) {
    return (
      <div className={`${styles.vars} ${styles.container}`} data-ui="tag-profile" aria-busy="true">
        {back}
        <div className={styles.loading}>Loading…</div>
      </div>
    )
  }

  if (error || !profile) {
    return (
      <div className={`${styles.vars} ${styles.container}`} data-ui="tag-profile">
        {back}
        <div className={styles.error}>
          <h1 className={styles.errorTitle}>This page did not open.</h1>
          <p>The tag may have been deleted, or the connection dropped.</p>
          <div className={styles.errorActions}>
            <button type="button" className={styles.primaryButton} onClick={() => { setLoading(true); setError(null); loadProfile(); loadEvents() }}>
              Try again
            </button>
            <Link to="/feed" className={styles.secondaryButton}>Go to Stories</Link>
          </div>
        </div>
      </div>
    )
  }

  const isOwner = user && user.id === profile.created_by_id
  const first = firstOf(profile.name) || profile.name
  const creator = profile.created_by_display_name || profile.created_by_username || 'the person who added them'
  const creatorFirst = firstOf(profile.created_by_display_name) || profile.created_by_username || 'them'

  // Can this user request to add a relationship to this tag profile?
  // They can if: logged in, not the owner, profile not merged, and don't already have a relationship
  const myRelationship = profile.relationships?.find(r => r.user_id === user?.id)
  const hasExistingRelationship = !!myRelationship
  const canRequestRelationship = user && !isOwner && !profile.is_merged && !hasExistingRelationship

  // Check if user's name matches the tag profile name (first and last name)
  // This determines if they should see the "This is me" button
  const checkNameMatch = () => {
    if (!user || !profile) return false

    // Get user's first and last name from their full_name or display_name
    const userFullName = (user.full_name || user.display_name || '').toLowerCase().trim()
    const profileName = (profile.name || '').toLowerCase().trim()

    if (!userFullName || !profileName) return false

    // Split names into parts
    const userParts = userFullName.split(/\s+/)
    const profileParts = profileName.split(/\s+/)

    // Need at least first and last name
    if (userParts.length < 2 || profileParts.length < 2) return false

    // Compare first name
    const userFirstName = userParts[0]
    const profileFirstName = profileParts[0]

    // Compare last name (last word in each)
    const userLastName = userParts[userParts.length - 1]
    const profileLastName = profileParts[profileParts.length - 1]

    return userFirstName === profileFirstName && userLastName === profileLastName
  }

  const nameMatches = checkNameMatch()
  const canClaim = user && !isOwner && !profile.is_merged && nameMatches
  const storyCount = events.length
  const chosenPerson = followingUsers.find(u => String(u.id) === String(addRelUserId))
  const chosenName = chosenPerson ? (chosenPerson.display_name || chosenPerson.full_name || chosenPerson.username) : ''

  return (
    <div className={`${styles.vars} ${styles.container}`} data-ui="tag-profile">
      {back}
      <header className={styles.header}>
        {profile.photo_url ? (
          <img src={profile.photo_url} alt="" className={styles.avatar} />
        ) : (
          <div className={styles.avatarPlaceholder} aria-hidden="true">{initialsOf(profile.name)}</div>
        )}

        <div className={styles.info}>
          <h1 className={styles.name}>{profile.name}</h1>

          {/* every relationship, each as one string: "Maya Hartley's pet" */}
          {profile.relationships && profile.relationships.length > 0 ? (
            <ul className={styles.relationshipsSection} data-ui="tag-relationships">
              {profile.relationships.map(rel => (
                <li key={rel.id} className={styles.relationshipItem}>
                  <Link to={`/profile/${rel.username}`} className={styles.relationshipLink}>
                    {`${possessive(rel.display_name || rel.username)} ${inSentence(rel.relationship_type)}`}
                  </Link>
                  {isOwner && (
                    <button
                      type="button"
                      className={styles.removeRelButton}
                      onClick={() => handleRemoveRelationship(rel)}
                      aria-label={`Remove ${possessive(first)} link to ${rel.display_name || rel.username}`}
                    >
                      <span aria-hidden="true">×</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : profile.relationship_to_creator && profile.created_by_username ? (
            // older tags carry only the creator's word
            <ul className={styles.relationshipsSection}>
              <li className={styles.relationshipItem}>
                <Link to={`/profile/${profile.created_by_username}`} className={styles.relationshipLink}>
                  {`${possessive(creator)} ${inSentence(profile.relationship_to_creator)}`}
                </Link>
              </li>
            </ul>
          ) : null}

          <p className={styles.taggedCount}>
            {storyCount === 0 ? 'Not in any stories yet' : storyCount >= STORIES_ASKED ? `In ${STORIES_ASKED} or more stories` : `In ${storyCount} ${storyCount === 1 ? 'story' : 'stories'}`}
          </p>

          {isOwner && (
            <div className={styles.ownerSection}>
              <p className={styles.ownerNote}>You added {first}.</p>
              <div className={styles.ownerActions}>
                <button type="button" className={styles.primaryButton} onClick={openEdit} data-ui="tag-profile-edit">
                  Edit {first}
                </button>
                <button type="button" className={styles.secondaryButton} onClick={openAddRelModal} data-ui="tag-profile-link">
                  Link to a relative
                </button>
              </div>
            </div>
          )}

          {/* non-owners who are not linked yet can say how they are related */}
          {canRequestRelationship && (
            <div className={styles.requestRelSection}>
              {existingRelRequest && String(existingRelRequest.message || '').startsWith(CREATOR_PROPOSAL_PREFIX) ? (
                // the creator linked you: it waits for your yes, in Notifications
                <>
                  <span className={`${styles.badge} ${styles.pending}`} data-ui="tag-profile-request-pending">
                    {creatorFirst} says {first} is your {inSentence(existingRelRequest.relationship_type)}
                  </span>
                  <Link to="/notifications?tab=tags" className={styles.secondaryButton}>See the request</Link>
                </>
              ) : existingRelRequest ? (
                <span className={`${styles.badge} ${styles.pending}`} data-ui="tag-profile-request-pending">
                  Waiting for {creatorFirst} to confirm
                </span>
              ) : (
                <button type="button" className={styles.secondaryButton} onClick={() => setShowRequestRelModal(true)} data-ui="tag-profile-request">
                  Add how you&apos;re related
                </button>
              )}
            </div>
          )}

          {hasExistingRelationship && !isOwner && (
            <div className={styles.myRelSection}>
              <span className={`${styles.badge} ${styles.approved}`}>
                Your {inSentence(myRelationship?.relationship_type)}
              </span>
            </div>
          )}

          {/* "This is me", for a member whose first and last name match the tag's */}
          {canClaim && (
            <div className={styles.claimSection}>
              {existingClaim ? (
                <span className={`${styles.badge} ${styles[existingClaim.status] || ''}`}>
                  {CLAIM_WORDS[existingClaim.status] || 'Your request is sent'}
                </span>
              ) : (
                <button type="button" className={styles.primaryButton} onClick={() => setShowClaimModal(true)} data-ui="tag-profile-claim">
                  This is me
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <section className={styles.eventsSection} aria-labelledby="tag-stories">
        <h2 className={styles.sectionTitle} id="tag-stories">Stories</h2>

        {events.length === 0 ? (
          <p className={styles.noEvents}>
            {first} isn&apos;t tagged in any stories yet.
          </p>
        ) : (
          <ul className={styles.storyList} data-ui="tag-stories">
            {events.map(e => (
              <li key={e.id}>
                <Link to={`/event/${e.slug || e.id}`} className={styles.story}>
                  <span className={styles.thumb}>
                    {e.cover_image_url ? <img src={getImageUrl(e.cover_image_url, 'small')} alt="" loading="lazy" decoding="async" /> : null}
                  </span>
                  <span className={styles.storyWords}>
                    <span className={styles.storyTitle}>{e.title}</span>
                    <span className={styles.storyMeta}>
                      {[e.author_display_name || e.author_full_name || e.author_username, shortDate(e.start_date)].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Claim */}
      {showClaimModal && (
        <Modal onClose={() => setShowClaimModal(false)} labelledBy="tag-claim-title" ui="tag-claim">
          <h2 className={styles.modalTitle} id="tag-claim-title">Are you {profile.name}?</h2>
          <p className={styles.modalDescription}>
            Ask {creator} to hand this tag over to you. When {creatorFirst} says yes, the stories {first} is tagged in move to your account.
          </p>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="tag-claim-message">A note to {creatorFirst} <span className={styles.optional}>optional</span></label>
            <textarea
              id="tag-claim-message"
              className={styles.textarea}
              value={claimMessage}
              onChange={e => setClaimMessage(e.target.value)}
              rows={3}
            />
          </div>

          <div className={styles.modalActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setShowClaimModal(false)}>
              Cancel
            </button>
            <button type="button" className={styles.primaryButton} onClick={handleSubmitClaim} disabled={claimSubmitting}>
              {claimSubmitting ? 'Sending…' : 'Send'}
            </button>
          </div>
        </Modal>
      )}

      {/* Link to a relative (owner) */}
      {showAddRelModal && (
        <Modal onClose={() => setShowAddRelModal(false)} labelledBy="tag-link-title" ui="tag-link">
          <h2 className={styles.modalTitle} id="tag-link-title">Link {first} to a relative</h2>
          <p className={styles.modalDescription}>
            Someone you follow. If it isn&apos;t you, they confirm first.
          </p>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="tag-link-person">Relative</label>
            <select
              id="tag-link-person"
              className={styles.select}
              value={addRelUserId}
              onChange={e => setAddRelUserId(e.target.value)}
            >
              <option value="">Choose someone</option>
              {followingUsers
                .filter(u => !profile.relationships?.some(r => r.user_id === u.id))
                .map(u => (
                  <option key={u.id} value={u.id}>
                    {u.display_name || u.full_name || u.username}
                  </option>
                ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="tag-link-word">{first} is their…</label>
            <select
              id="tag-link-word"
              className={styles.select}
              value={addRelType}
              onChange={e => setAddRelType(e.target.value)}
            >
              <option value="">Choose a word</option>
              {RELATIONSHIP_OPTIONS.map(rel => (
                <option key={rel} value={rel}>{optionLabel(rel)}</option>
              ))}
            </select>
            {chosenName && addRelType ? (
              <p className={styles.fieldHint}>{`${profile.name} is ${possessive(chosenName)} ${addRelType}.`}</p>
            ) : null}
          </div>

          <div className={styles.modalActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setShowAddRelModal(false)}>
              Cancel
            </button>
            <button type="button" className={styles.primaryButton} onClick={handleAddRelationship} disabled={addRelSubmitting || !addRelUserId || !addRelType}>
              {addRelSubmitting ? 'Linking…' : 'Link'}
            </button>
          </div>
        </Modal>
      )}

      {/* How you're related (non-owners) */}
      {showRequestRelModal && (
        <Modal onClose={() => setShowRequestRelModal(false)} labelledBy="tag-request-title" ui="tag-request">
          <h2 className={styles.modalTitle} id="tag-request-title">How are you related to {first}?</h2>
          <p className={styles.modalDescription}>
            {creator} added {first}. {creatorFirst} confirms, then it shows here.
          </p>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="tag-request-word">{first} is your…</label>
            <select
              id="tag-request-word"
              className={styles.select}
              value={requestRelType}
              onChange={e => setRequestRelType(e.target.value)}
            >
              <option value="">Choose a word</option>
              {RELATIONSHIP_OPTIONS.map(rel => (
                <option key={rel} value={rel}>{optionLabel(rel)}</option>
              ))}
            </select>
          </div>

          <div className={styles.formGroup}>
            <label className={styles.label} htmlFor="tag-request-message">A note to {creatorFirst} <span className={styles.optional}>optional</span></label>
            <textarea
              id="tag-request-message"
              className={styles.textarea}
              value={requestRelMessage}
              onChange={e => setRequestRelMessage(e.target.value)}
              rows={2}
            />
          </div>

          <div className={styles.modalActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => setShowRequestRelModal(false)}>
              Cancel
            </button>
            <button type="button" className={styles.primaryButton} onClick={handleRequestRelationship} disabled={requestRelSubmitting || !requestRelType}>
              {requestRelSubmitting ? 'Sending…' : 'Send'}
            </button>
          </div>
        </Modal>
      )}

      {/* Edit, and Delete inside it: the Tags page's sheet */}
      {isOwner && sheetMounted ? (
        <Suspense fallback={null}>
          <TagSheet
            open={editing}
            tag={profile}
            onClose={() => setEditing(false)}
            onSaved={(t) => {
              setProfile((p) => ({ ...p, ...t }))
              setEditing(false)
              showToast('Saved.', 'success')
            }}
            onDeleted={(t) => {
              setEditing(false)
              showToast(`${t.name} is deleted.`, 'success')
              navigate('/tags', { replace: true })
            }}
          />
        </Suspense>
      ) : null}
    </div>
  )
}

export default TagProfilePage
