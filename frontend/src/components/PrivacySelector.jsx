import { useState, useEffect } from 'react'
import apiService from '../services/api'
import styles from './PrivacySelector.module.css'

/**
 * Privacy Selector Component
 *
 * Who can see a story:
 * - Public: Everyone can see
 * - Followers: Only followers
 * - Close Family: Only close family members
 * - Custom Group: Specific group of people
 * - Private: Only author
 */
function PrivacySelector({ value, onChange, customGroupId, onCustomGroupChange }) {
  const [customGroups, setCustomGroups] = useState([])
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    // Load custom groups when user selects custom_group privacy
    if (value === 'custom_group') {
      loadCustomGroups()
    }
  }, [value])

  async function loadCustomGroups() {
    setLoading(true)
    try {
      const groups = await apiService.getCustomGroups()
      setCustomGroups(groups)
    } catch (error) {
      console.error('Failed to load custom groups:', error)
    } finally {
      setLoading(false)
    }
  }

  // The app's order and names (daylight/create/maker.js AUDIENCES), in words: no icons.
  const privacyOptions = [
    {
      value: 'private',
      label: 'Private',
      description: 'Only you'
    },
    {
      value: 'close_family',
      label: 'Close Family',
      description: 'Followers you have marked as close family'
    },
    {
      value: 'followers',
      label: 'Followers',
      description: 'People who follow you'
    },
    {
      value: 'custom_group',
      label: 'Custom Group',
      description: 'A group of people you choose'
    },
    {
      value: 'public',
      label: 'Public',
      description: 'Anyone, signed in or not'
    }
  ]

  return (
    <div className={styles.container}>
      <label className={styles.label}>Who can see this story?</label>

      <div className={styles.options}>
        {privacyOptions.map(option => (
          <button
            key={option.value}
            type="button"
            className={`${styles.option} ${value === option.value ? styles.selected : ''}`}
            onClick={() => onChange(option.value)}
            aria-pressed={value === option.value}
          >
            <div className={styles.optionContent}>
              <span className={styles.optionLabel}>{option.label}</span>
              <span className={styles.optionDescription}>{option.description}</span>
            </div>
          </button>
        ))}
      </div>

      {/* Custom Group Selector */}
      {value === 'custom_group' && (
        <div className={styles.groupSelector}>
          {loading ? (
            <p className={styles.loadingText}>Loading your groups…</p>
          ) : customGroups.length === 0 ? (
            <div className={styles.noGroups}>
              <p>You have no groups yet.</p>
              <a href="/groups/new" className={styles.createLink}>
                Create a group
              </a>
            </div>
          ) : (
            <select
              className={styles.groupSelect}
              value={customGroupId || ''}
              onChange={(e) => onCustomGroupChange(parseInt(e.target.value))}
              required
            >
              <option value="">Choose a group</option>
              {customGroups.map(group => (
                <option key={group.id} value={group.id}>
                  {group.name} ({group.member_count} members)
                </option>
              ))}
            </select>
          )}
        </div>
      )}
    </div>
  )
}

export default PrivacySelector
