import { useState, useEffect } from 'react'
import { Link } from 'react-router-dom'
import apiService from '../services/api'
import { useAuth } from '../context/AuthContext'
import styles from './MyFeedback.module.css'

// The same server as services/api.js
const API_URL = import.meta.env.VITE_API_URL
  || (typeof window !== 'undefined' && window.location.hostname !== 'localhost'
      ? 'https://ofs-sept25.vercel.app'
      : 'http://localhost:8000')

// The words the feedback form uses (components/FeedbackWidget.jsx)
const TYPE_LABELS = {
  bug: 'Bug',
  feature: 'Idea',
  general: 'Other'
}

const STATUS_LABELS = {
  new: 'Sent',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed'
}

const openFeedback = () => window.dispatchEvent(new Event('open-feedback'))

/**
 * /my-feedback: what the member has sent us and our replies. Its label in the profile menu is
 * "Your feedback", so that is its title. A failed load says so with Try again; it is never
 * shown as "No feedback yet".
 */
function MyFeedback() {
  const { user, loading: authLoading } = useAuth()
  const [feedback, setFeedback] = useState([])
  // 'loading' | 'ready' | 'error'
  const [state, setState] = useState('loading')

  useEffect(() => {
    if (user) loadFeedback()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id])

  // Not apiService.getMyFeedback(): it answers an empty list when the request fails.
  async function loadFeedback() {
    setState('loading')
    try {
      const response = await fetch(`${API_URL}/api/v1/feedback/my-feedback`, {
        headers: await apiService.getAuthHeaders()
      })
      if (!response.ok) throw new Error(`my-feedback answered ${response.status}`)
      const data = await response.json()
      setFeedback(data.feedback || [])
      setState('ready')
    } catch (err) {
      console.error('Failed to load feedback:', err)
      setState('error')
    }
  }

  function formatDate(dateString) {
    if (!dateString) return ''
    const date = new Date(dateString)
    return date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
  }

  const signedOut = !authLoading && !user

  return (
    <div className={styles.container} data-ui="my-feedback">
      <header className={styles.header}>
        <h1 className={styles.title}>Your feedback</h1>
        <p className={styles.subtitle}>
          What you have sent us, and our replies.
        </p>
      </header>

      {signedOut ? (
        <div className={styles.empty}>
          <h2>Sign in to see your feedback</h2>
          <p>Your messages to us and our replies are kept with your account.</p>
          <Link to="/login" className={styles.button}>Sign in</Link>
        </div>
      ) : state === 'error' ? (
        <div className={`${styles.empty} ${styles.error}`} role="alert" data-ui="load-error">
          <h2>Your feedback did not load.</h2>
          <p>Something went wrong on our side or with the connection. Try again in a moment.</p>
          <button type="button" className={styles.button} onClick={loadFeedback}>Try again</button>
        </div>
      ) : state === 'loading' ? (
        <div className={styles.loading} role="status">Loading your feedback…</div>
      ) : feedback.length === 0 ? (
        <div className={styles.empty}>
          <h2>No feedback yet</h2>
          <p>When you send us feedback, it shows here with any replies from us.</p>
          <button type="button" className={styles.button} onClick={openFeedback}>Send feedback</button>
        </div>
      ) : (
        <div className={styles.feedbackList}>
          {feedback.map(item => (
            <article key={item.id} className={styles.feedbackCard}>
              <div className={styles.cardHeader}>
                <span className={`${styles.typeBadge} ${styles[item.feedback_type] || ''}`}>
                  {TYPE_LABELS[item.feedback_type] || item.feedback_type}
                </span>
                <span className={`${styles.statusBadge} ${styles[item.status] || ''}`}>
                  {STATUS_LABELS[item.status] || item.status}
                </span>
                <span className={styles.date}>{formatDate(item.created_at)}</span>
              </div>

              <div className={styles.message}>
                {item.message}
              </div>

              {item.attachment_url && (
                <div className={styles.attachment}>
                  {item.attachment_url.includes('video') ? (
                    <video src={item.attachment_url} controls className={styles.attachmentMedia} />
                  ) : (
                    <img src={item.attachment_url} alt="What you attached" className={styles.attachmentMedia} />
                  )}
                </div>
              )}

              {item.admin_reply && (
                <div className={styles.replySection}>
                  <div className={styles.replyHeader}>
                    <span className={styles.replyLabel}>Our reply</span>
                    {item.admin_reply_at && (
                      <span className={styles.replyDate}>{formatDate(item.admin_reply_at)}</span>
                    )}
                  </div>
                  <div className={styles.replyContent}>
                    {item.admin_reply}
                  </div>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

export default MyFeedback
