import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useToast } from '../components/Toast'
import { apiFetch } from '../daylight/lib/http.js'
import { useSeoHead, pageDescriptor } from '../content/useSeoHead.js'
import styles from './Contact.module.css'

const SUPPORT_EMAIL = 'support@ourfamilysocials.com'

const CONTACT_PAGE = pageDescriptor({
  path: '/contact',
  title: 'Contact Us - Our Family Socials',
  description: 'Questions, ideas or feedback about Our Family Socials? Send us a message and we will get back to you.'
})

function Contact() {
  useSeoHead(CONTACT_PAGE)
  const { showToast } = useToast()
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    subject: '',
    message: ''
  })
  const [isSubmitting, setIsSubmitting] = useState(false)
  // null, 'sent' or 'failed': what the line under the button says
  const [result, setResult] = useState(null)

  const handleChange = (e) => {
    setResult(null)
    setFormData({
      ...formData,
      [e.target.name]: e.target.value
    })
  }

  // POST /api/v1/contact (no account needed). "Message sent" only on a 200; on any
  // failure what the person typed stays and the address is shown to copy.
  const handleSubmit = async (e) => {
    e.preventDefault()
    if (isSubmitting) return
    setIsSubmitting(true)
    setResult(null)
    const website = e.target.elements.website?.value || ''
    try {
      await apiFetch('/contact', {
        method: 'POST',
        auth: false,
        body: {
          name: formData.name.trim(),
          email: formData.email.trim(),
          subject: formData.subject.trim(),
          message: formData.message.trim(),
          website
        }
      })
      showToast('Message sent! We\'ll get back to you soon.', 'success')
      setFormData({ name: '', email: '', subject: '', message: '' })
      setResult('sent')
    } catch {
      setResult('failed')
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <Link to="/" className={styles.logo}>
          Our Family Socials
        </Link>
      </div>

      <div className={styles.content}>
        <div className={styles.intro}>
          <h1>Contact Us</h1>
          <p>Have a question or feedback? We'd love to hear from you.</p>
        </div>

        <div className={styles.formWrapper}>
          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.formGroup}>
              <label htmlFor="name">Name</label>
              <input
                type="text"
                id="name"
                name="name"
                value={formData.name}
                onChange={handleChange}
                placeholder="Your name"
                maxLength={100}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="email">Email</label>
              <input
                type="email"
                id="email"
                name="email"
                value={formData.email}
                onChange={handleChange}
                placeholder="your@email.com"
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="subject">Subject</label>
              <input
                type="text"
                id="subject"
                name="subject"
                value={formData.subject}
                onChange={handleChange}
                placeholder="What's this about?"
                maxLength={150}
                required
              />
            </div>

            <div className={styles.formGroup}>
              <label htmlFor="message">Message</label>
              <textarea
                id="message"
                name="message"
                value={formData.message}
                onChange={handleChange}
                placeholder="Tell us more..."
                rows={6}
                minLength={10}
                maxLength={5000}
                required
              />
            </div>

            {/* Left empty by people; a bot that fills it gets a quiet 200 and nothing is sent. */}
            <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
              <label htmlFor="website">Website</label>
              <input type="text" id="website" name="website" tabIndex={-1} autoComplete="off" defaultValue="" />
            </div>

            <button type="submit" className={styles.submitButton} disabled={isSubmitting}>
              {isSubmitting ? 'Sending...' : 'Send Message'}
            </button>

            {result === 'sent' ? (
              <p className={styles.infoItem} role="status">Message sent! We'll get back to you soon.</p>
            ) : null}
            {result === 'failed' ? (
              <p className={styles.infoItem} role="alert">
                Your message did not go through. Please email it to us at {SUPPORT_EMAIL}. What you wrote is still here to copy.
              </p>
            ) : null}
          </form>

          <div className={styles.contactInfo}>
            <h3>Other ways to reach us</h3>
            <div className={styles.infoItem}>
              <strong>Email:</strong> {SUPPORT_EMAIL}
            </div>
            <div className={styles.infoItem}>
              <strong>For legal matters:</strong> legal@ourfamilysocials.com
            </div>
            <div className={styles.infoItem}>
              <strong>For privacy concerns:</strong> privacy@ourfamilysocials.com
            </div>
          </div>
        </div>

        <div className={styles.actions}>
          <Link to="/" className={styles.backButton}>← Back to Home</Link>
        </div>
      </div>
    </div>
  )
}

export default Contact
