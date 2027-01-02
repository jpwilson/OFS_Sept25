import { useState, useEffect, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabaseClient'
import confetti from 'canvas-confetti'
import posthog from 'posthog-js'
import api from '../services/api'
import styles from './Billing.module.css'

const API_URL = typeof window !== 'undefined' && window.location.hostname !== 'localhost'
  ? (import.meta.env.VITE_API_URL || 'https://ofs-sept25.vercel.app')
  : 'http://localhost:8000'
const API_BASE = `${API_URL}/api/v1`

export default function Billing() {
  const {
    user,
    loading: authLoading,
    isTrialActive,
    trialDaysRemaining,
    isWithinFirst5Days,
    isPaidSubscriber,
    isSubscriptionCanceled,
    isFixedTermPlan,
    subscriptionEndsAt,
    subscriptionStartedAt,
    isTrialExpired,
    isExpired,
    subscriptionTier,
    subscriptionStatus
  } = useAuth()
  const navigate = useNavigate()
  const [billingPeriod, setBillingPeriod] = useState('annual')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  // Payment history state. historyState: 'idle' | 'loading' | 'ready' | 'error'. A failed load
  // is said in place with Try again, never shown as "No payments yet".
  const [paymentHistory, setPaymentHistory] = useState({ payments: [], total_spent: '$0.00' })
  const [historyState, setHistoryState] = useState('idle')
  const [emailingHistory, setEmailingHistory] = useState(false)
  const [emailSent, setEmailSent] = useState(false)
  const [emailError, setEmailError] = useState(null)

  // Receipt preference state. prefState as historyState; the switch is disabled until it loads.
  const [receiptPreference, setReceiptPreference] = useState(false)
  const [prefState, setPrefState] = useState('idle')
  const [savingPreference, setSavingPreference] = useState(false)
  const [prefSaveError, setPrefSaveError] = useState(null)

  // Check for success/cancel query params - must be before any conditional returns
  const urlParams = new URLSearchParams(window.location.search)
  const isSuccess = urlParams.get('success') === 'true'
  const isCanceled = urlParams.get('canceled') === 'true'

  // Celebration confetti on successful subscription - must be before any conditional returns.
  // Once per checkout: the member's profile is refreshed several times while this page is
  // open, and ?success=true stays in the address for a reload or Back. Stripe adds the
  // checkout's session_id to the address; a checkout already counted is not counted again.
  const checkoutCelebrated = useRef(false)
  useEffect(() => {
    if (!isSuccess || !user?.id || checkoutCelebrated.current) return
    checkoutCelebrated.current = true
    const sessionId = new URLSearchParams(window.location.search).get('session_id')
    const onceKey = sessionId && `ofs:checkout_completed:${sessionId}`
    try {
      if (onceKey && localStorage.getItem(onceKey)) return
      if (onceKey) localStorage.setItem(onceKey, '1')
    } catch {
      /* storage blocked: the ref still counts this visit once */
    }
    // Track checkout completion event (only use user ID)
    if (posthog.__loaded) {
      posthog.capture('checkout_completed', {
        user_id: user.id,
      })
    }
    
    // Fire confetti from both sides
    const duration = 3000
    const end = Date.now() + duration

    const frame = () => {
      // Left side
      confetti({
        particleCount: 3,
        angle: 60,
        spread: 55,
        origin: { x: 0, y: 0.6 },
        colors: ['#667eea', '#764ba2', '#f093fb', '#f5576c', '#4fd1c5']
      })
      // Right side
      confetti({
        particleCount: 3,
        angle: 120,
        spread: 55,
        origin: { x: 1, y: 0.6 },
        colors: ['#667eea', '#764ba2', '#f093fb', '#f5576c', '#4fd1c5']
      })

      if (Date.now() < end) {
        requestAnimationFrame(frame)
      }
    }
    frame()

    // Big burst in the center
    setTimeout(() => {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { x: 0.5, y: 0.5 },
        colors: ['#667eea', '#764ba2', '#f093fb', '#f5576c', '#4fd1c5']
      })
    }, 500)
  }, [isSuccess, user?.id])

  // Payments and the receipt setting are shown to paid members and to members whose plan has
  // ended (they may have paid before).
  const showsAccount = isPaidSubscriber || isExpired

  // These two reads must fail loudly: api.getPaymentHistory() and api.getReceiptPreference()
  // answer an empty list and `false` when the request fails, which read as "No payments yet"
  // and a receipt switch that is off.
  const getJson = async (path) => {
    const response = await fetch(`${API_BASE}${path}`, { headers: await api.getAuthHeaders() })
    if (!response.ok) throw new Error(`${path} answered ${response.status}`)
    return response.json()
  }

  const loadHistory = async () => {
    setHistoryState('loading')
    try {
      const data = await getJson('/stripe/payment-history')
      setPaymentHistory({ payments: data.payments || [], total_spent: data.total_spent || '$0.00' })
      setHistoryState('ready')
    } catch (err) {
      console.error('Failed to load payment history:', err)
      setHistoryState('error')
    }
  }

  const loadReceiptPreference = async () => {
    setPrefState('loading')
    try {
      const data = await getJson('/stripe/receipt-preference')
      setReceiptPreference(!!data.notify_payment_receipts)
      setPrefState('ready')
    } catch (err) {
      console.error('Failed to load the receipt setting:', err)
      setPrefState('error')
    }
  }

  useEffect(() => {
    if (!showsAccount) return
    loadHistory()
    loadReceiptPreference()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showsAccount])

  const handleEmailHistory = async () => {
    setEmailingHistory(true)
    setEmailSent(false)
    setEmailError(null)
    try {
      await api.emailBillingHistory()
      setEmailSent(true)
      setTimeout(() => setEmailSent(false), 5000)
    } catch (err) {
      // Said beside the button (a rate limit, for one), where the member is looking
      setEmailError(err.message || 'Your billing history was not sent. Try again in a moment.')
      setTimeout(() => setEmailError(null), 8000)
    } finally {
      setEmailingHistory(false)
    }
  }

  const handleReceiptToggle = async () => {
    setSavingPreference(true)
    setPrefSaveError(null)
    try {
      const newValue = !receiptPreference
      await api.updateReceiptPreference(newValue)
      setReceiptPreference(newValue)
    } catch (err) {
      setPrefSaveError('That change was not saved. Try again in a moment.')
    } finally {
      setSavingPreference(false)
    }
  }

  const getAuthHeaders = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (session?.access_token) {
      return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`
      }
    }
    const legacyToken = localStorage.getItem('token')
    return {
      'Content-Type': 'application/json',
      ...(legacyToken && { 'Authorization': `Bearer ${legacyToken}` })
    }
  }

  const handleSubscribe = async (priceType = null) => {
    setLoading(true)
    setError(null)

    const selectedPrice = priceType || billingPeriod

    try {
      const headers = await getAuthHeaders()
      const currentUrl = window.location.origin

      const response = await fetch(`${API_BASE}/stripe/create-checkout-session`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          price_id: selectedPrice,
          success_url: `${currentUrl}/billing?success=true`,
          cancel_url: `${currentUrl}/billing?canceled=true`
        })
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.detail || 'Failed to create checkout session')
      }

      const data = await response.json()

      // Track checkout start event (only use user ID and billing period)
      if (posthog.__loaded) {
        posthog.capture('checkout_started', {
          user_id: user?.id,
          billing_period: selectedPrice,
        })
      }

      // Redirect to Stripe Checkout
      window.location.href = data.checkout_url
    } catch (err) {
      console.error('Checkout error:', err)
      setError(err.message || 'Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  const handleManageSubscription = async () => {
    setLoading(true)
    setError(null)

    try {
      const headers = await getAuthHeaders()
      const currentUrl = window.location.origin

      const response = await fetch(`${API_BASE}/stripe/create-portal-session?return_url=${encodeURIComponent(currentUrl + '/billing')}`, {
        method: 'POST',
        headers
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.detail || 'Failed to open customer portal')
      }

      const data = await response.json()

      // Redirect to Stripe Customer Portal
      window.location.href = data.portal_url
    } catch (err) {
      console.error('Portal error:', err)
      setError(err.message || 'Something went wrong. Please try again.')
      setLoading(false)
    }
  }

  const hasPayments = historyState === 'ready' && paymentHistory.payments.length > 0
  const noPaymentsYet = historyState === 'ready' && paymentHistory.payments.length === 0

  // Show loading while auth is being determined
  if (authLoading) {
    return (
      <div className={styles.container}>
        <div className={styles.content}>
          <h1 className={styles.title}>Plan and billing</h1>
          <p className={styles.loadingText}>Loading…</p>
        </div>
      </div>
    )
  }

  if (!user) {
    return (
      <div className={styles.container}>
        <div className={styles.content}>
          <h1 className={styles.title}>Plan and billing</h1>
          <p className={styles.statusSubtext}>Sign in to see your plan.</p>
          <button onClick={() => navigate('/login')} className={styles.primaryButton}>
            Sign in
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <div className={styles.header}>
          <h1 className={styles.title}>Plan and billing</h1>
        </div>

        {/* Success Message */}
        {isSuccess && (
          <div className={styles.successMessage}>
            <div>
              <strong>Your plan is active</strong>
              <p>Thank you for your support.</p>
            </div>
          </div>
        )}

        {/* Canceled Message */}
        {isCanceled && (
          <div className={styles.canceledMessage}>
            <div>
              <strong>Checkout canceled</strong>
              <p>You can choose a plan whenever you are ready.</p>
            </div>
          </div>
        )}

        {/* Error Message */}
        {error && (
          <div className={styles.errorMessage} role="alert">
            <p>{error}</p>
          </div>
        )}

        {/* Current Status Card */}
        <div className={styles.statusCard}>
          <div className={styles.statusHeader}>
            <h2>Your plan</h2>
            {isPaidSubscriber ? (
              isSubscriptionCanceled ? (
                <span className={`${styles.badge} ${styles.cancelingBadge}`}>Pro, canceled</span>
              ) : (
                <span className={styles.badge}>Pro</span>
              )
            ) : isTrialActive ? (
              <span className={`${styles.badge} ${styles.trialBadge}`}>Trial</span>
            ) : (
              <span className={`${styles.badge} ${styles.expiredBadge}`}>Expired</span>
            )}
          </div>

          {isPaidSubscriber ? (
            <div className={styles.statusContent}>
              {isSubscriptionCanceled ? (
                <>
                  <p className={styles.statusText}>
                    {subscriptionEndsAt ? (
                      subscriptionEndsAt < new Date() ? (
                        <>Your subscription ended on{' '}
                          <strong>
                            {subscriptionEndsAt.toLocaleDateString('en-US', {
                              month: 'long', day: 'numeric', year: 'numeric'
                            })}
                          </strong>
                        </>
                      ) : subscriptionEndsAt.toDateString() === new Date().toDateString() ? (
                        <>Your subscription ends <strong>today</strong></>
                      ) : (
                        <>Your subscription will end on{' '}
                          <strong>
                            {subscriptionEndsAt.toLocaleDateString('en-US', {
                              month: 'long', day: 'numeric', year: 'numeric'
                            })}
                          </strong>
                        </>
                      )
                    ) : (
                      <>Your subscription has been canceled</>
                    )}
                  </p>
                  <p className={styles.statusSubtext}>
                    {subscriptionEndsAt && subscriptionEndsAt >= new Date()
                      ? 'You keep full access until then. You can resubscribe anytime.'
                      : 'You can resubscribe anytime to regain full access.'}
                  </p>
                </>
              ) : isFixedTermPlan ? (
                <p className={styles.statusText}>
                  You have the <strong>Pro</strong> plan until{' '}
                  <strong>
                    {subscriptionEndsAt.toLocaleDateString('en-US', {
                        month: 'long', day: 'numeric', year: 'numeric'
                      })}
                  </strong>
                </p>
              ) : (
                <p className={styles.statusText}>
                  You're on the <strong>Pro</strong> plan. Thank you for your support.
                </p>
              )}
              {!isFixedTermPlan && (
                <button
                  className={styles.secondaryButton}
                  onClick={handleManageSubscription}
                  disabled={loading}
                >
                  {isSubscriptionCanceled ? 'Resubscribe' : 'Manage billing'}
                </button>
              )}
            </div>
          ) : isTrialActive ? (
            <div className={styles.statusContent}>
              <p className={styles.statusText}>
                <span className={styles.daysCount}>{trialDaysRemaining}</span> {trialDaysRemaining === 1 ? 'day' : 'days'} left in your free trial
              </p>
              {isWithinFirst5Days && (
                <div className={styles.earlyBirdAlert}>
                  <span>Subscribe now and get your <strong>first month free</strong>: 60 days in all.</span>
                </div>
              )}
            </div>
          ) : (
            <div className={styles.statusContent}>
              <p className={styles.statusText}>
                {isExpired && subscriptionEndsAt ? (
                  <>Your plan ended on{' '}
                    <strong>
                      {subscriptionEndsAt.toLocaleDateString('en-US', {
                        month: 'long', day: 'numeric', year: 'numeric'
                      })}
                    </strong>
                  </>
                ) : user?.trial_end_date ? (
                  <>Your free trial ended on{' '}
                    <strong>
                      {new Date(user.trial_end_date).toLocaleDateString('en-US', {
                        month: 'long', day: 'numeric', year: 'numeric'
                      })}
                    </strong>
                  </>
                ) : (
                  <>Your free trial has ended</>
                )}
              </p>
              <button
                className={styles.primaryButton}
                onClick={() => {
                  const pricingSection = document.getElementById('pricing-section')
                  if (pricingSection) {
                    pricingSection.scrollIntoView({ behavior: 'smooth' })
                  }
                }}
                style={{ marginTop: '12px', fontSize: '16px', padding: '14px 32px' }}
              >
                Choose a plan
              </button>
              <p className={styles.statusSubtext} style={{ marginTop: '8px' }}>
                Enjoy all the benefits and share your life with your family.
              </p>
            </div>
          )}
        </div>

        {/* Payment History Section (show if paid or expired) */}
        {(isPaidSubscriber || isExpired) && (
          <>
            {/* Plan Details */}
            <div className={styles.planDetailsCard}>
              <h2>Plan details</h2>
              <div className={styles.planDetails}>
                <div className={styles.planDetailRow}>
                  <span className={styles.planDetailLabel}>Plan</span>
                  <span className={styles.planDetailValue}>
                    {isExpired ? 'Free' :
                     subscriptionTier === 'premium' ? 'Pro' : subscriptionTier.charAt(0).toUpperCase() + subscriptionTier.slice(1)}
                  </span>
                </div>
                {subscriptionStartedAt && (
                  <div className={styles.planDetailRow}>
                    <span className={styles.planDetailLabel}>Member since</span>
                    <span className={styles.planDetailValue}>
                      {new Date(subscriptionStartedAt).toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </span>
                  </div>
                )}
                {subscriptionEndsAt && !isSubscriptionCanceled && (
                  <div className={styles.planDetailRow}>
                    <span className={styles.planDetailLabel}>
                      {isExpired ? 'Ended on' : isFixedTermPlan ? 'Plan ends on' : noPaymentsYet ? 'First billing date' : 'Next billing date'}
                    </span>
                    <span className={styles.planDetailValue}>
                      {subscriptionEndsAt.toLocaleDateString('en-US', {
                        month: 'long',
                        day: 'numeric',
                        year: 'numeric'
                      })}
                    </span>
                  </div>
                )}
                {!isExpired && !isFixedTermPlan && noPaymentsYet && subscriptionEndsAt && (
                  <div className={styles.trialNotice}>
                    You're in your free trial period. Billing starts on the date above.
                  </div>
                )}
              </div>
            </div>

            {/* Payment History */}
            <div className={styles.paymentHistoryCard} data-ui="billing-payments">
              <div className={styles.paymentHistoryHeader}>
                <h2>Payments</h2>
                {hasPayments && (
                  <span className={styles.totalSpent}>
                    Total {paymentHistory.total_spent}
                  </span>
                )}
              </div>

              {historyState === 'error' ? (
                <div className={styles.loadError} role="alert" data-ui="load-error">
                  <p className={styles.loadErrorTitle}>Your payments did not load.</p>
                  <p className={styles.loadErrorText}>Something went wrong on our side or with the connection. Try again in a moment.</p>
                  <button type="button" className={styles.secondaryButton} onClick={loadHistory}>
                    Try again
                  </button>
                </div>
              ) : historyState !== 'ready' ? (
                <p className={styles.loadingText}>Loading your payments…</p>
              ) : noPaymentsYet ? (
                <p className={styles.emptyText}>No payments yet</p>
              ) : (
                <div className={styles.paymentTable}>
                  <div className={styles.paymentTableHeader}>
                    <span>Date</span>
                    <span>Description</span>
                    <span>Amount</span>
                    <span>Status</span>
                  </div>
                  {paymentHistory.payments.map((payment, idx) => (
                    <div key={idx} className={styles.paymentRow}>
                      <span>{payment.date}</span>
                      <span>{payment.description}</span>
                      <span>{payment.amount}</span>
                      <span className={styles.statusPaid}>{payment.status}</span>
                    </div>
                  ))}
                </div>
              )}

              {hasPayments && (
                <div className={styles.paymentActions}>
                  <button
                    className={styles.emailHistoryButton}
                    onClick={handleEmailHistory}
                    disabled={emailingHistory}
                  >
                    {emailingHistory ? 'Sending…' : 'Email my billing history'}
                  </button>
                  {emailSent && (
                    <span className={styles.emailSentMessage} role="status">Sent. Check your email.</span>
                  )}
                </div>
              )}
              {emailError && (
                <div className={`${styles.errorMessage} ${styles.inlineError}`} role="alert">
                  <p>{emailError}</p>
                </div>
              )}
            </div>

            {/* Billing Settings */}
            <div className={styles.billingSettingsCard} data-ui="billing-receipts">
              <h2>Receipts</h2>
              <div className={styles.settingRow}>
                <div className={styles.settingInfo}>
                  <span className={styles.settingLabel} id="billing-receipts-label">Email me a receipt</span>
                  <span className={styles.settingDescription}>
                    Each time your plan renews
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={receiptPreference}
                  aria-labelledby="billing-receipts-label"
                  className={`${styles.toggleButton} ${receiptPreference ? styles.toggleOn : ''}`}
                  onClick={handleReceiptToggle}
                  disabled={savingPreference || prefState !== 'ready'}
                >
                  <span className={styles.toggleKnob} />
                </button>
              </div>
              {prefState === 'error' && (
                <div className={styles.loadError} role="alert" data-ui="load-error">
                  <p className={styles.loadErrorTitle}>Your receipt setting did not load.</p>
                  <p className={styles.loadErrorText}>Try again in a moment.</p>
                  <button type="button" className={styles.secondaryButton} onClick={loadReceiptPreference}>
                    Try again
                  </button>
                </div>
              )}
              {prefSaveError && (
                <div className={`${styles.errorMessage} ${styles.inlineError}`} role="alert">
                  <p>{prefSaveError}</p>
                </div>
              )}
            </div>
          </>
        )}

        {/* Pricing Section (show if not paid) */}
        {!isPaidSubscriber && (
          <div id="pricing-section">
            {/* Billing Toggle */}
            <div className={styles.billingToggle}>
              <button
                className={`${styles.toggleOption} ${billingPeriod === 'monthly' ? styles.active : ''}`}
                onClick={() => setBillingPeriod('monthly')}
              >
                Monthly
              </button>
              <button
                className={`${styles.toggleOption} ${billingPeriod === 'annual' ? styles.active : ''}`}
                onClick={() => setBillingPeriod('annual')}
              >
                Annual
                <span className={styles.saveBadge}>Save $36</span>
              </button>
            </div>

            {/* Price Cards Row */}
            <div className={styles.pricingRow}>
              {/* Subscription Card */}
              <div className={styles.priceCard}>
                <div className={styles.priceHeader}>
                  <h3>Pro</h3>
                </div>
                <div className={styles.priceAmount}>
                  <span className={styles.currency}>$</span>
                  <span className={styles.price}>{billingPeriod === 'annual' ? '108' : '12'}</span>
                  <span className={styles.period}>/{billingPeriod === 'annual' ? 'year' : 'month'}</span>
                </div>
                {billingPeriod === 'annual' && (
                  <p className={styles.monthlyBreakdown}>That's only $9/month</p>
                )}

                <ul className={styles.features}>
                  <li>Create unlimited stories</li>
                  <li>Photo and video uploads</li>
                  <li>Journey mapping</li>
                  <li>GPS extraction from photos</li>
                  <li>Privacy controls</li>
                  <li>Rich text editor</li>
                  <li>AI Create and Smart Import</li>
                </ul>

                <button
                  className={styles.subscribeButton}
                  onClick={() => handleSubscribe()}
                  disabled={loading}
                >
                  {loading ? 'One moment…' : 'Subscribe now'}
                </button>

                <p className={styles.guarantee}>
                  Cancel anytime.
                </p>
              </div>

              {/* Lifetime Card */}
              <div className={styles.lifetimeCard}>
                <div className={styles.lifetimeHeader}>
                  <h3>Lifetime</h3>
                  <span className={styles.lifetimeBadge}>Best value</span>
                </div>
                <div className={styles.priceAmount}>
                  <span className={styles.currency}>$</span>
                  <span className={styles.price}>294</span>
                  <span className={styles.period}>one-time</span>
                </div>
                <p className={styles.lifetimeDescription}>
                  Pay once, use forever. No recurring fees, no renewals.
                </p>

                <ul className={styles.features}>
                  <li>Everything in Pro</li>
                  <li>No recurring fees</li>
                  <li>All future updates</li>
                  <li>Priority support</li>
                  <li>Early access to features</li>
                  <li>Best long-term value</li>
                </ul>

                <button
                  className={styles.lifetimeButton}
                  onClick={() => handleSubscribe('lifetime')}
                  disabled={loading}
                >
                  {loading ? 'One moment…' : 'Get Lifetime'}
                </button>
              </div>
            </div>

          </div>
        )}

        {/* FAQ Section */}
        <div className={styles.faqSection}>
          <h2>Questions</h2>

          <div className={styles.faqItem}>
            <h3>What happens when my trial ends?</h3>
            <p>Your free account keeps the feed, your own stories, every story set to Public and the stories of the people you follow, all open to you, with likes and comments. Opening everything else, and publishing new stories, comes with an active trial or subscription. Pick Pro or Lifetime whenever you are ready, and you are publishing again straight away.</p>
          </div>

          <div className={styles.faqItem}>
            <h3>Can I cancel anytime?</h3>
            <p>Yes. You can cancel your plan at any time, and you keep it until the end of the period you paid for.</p>
          </div>

          <div className={styles.faqItem}>
            <h3>What payment methods do you accept?</h3>
            <p>We accept all major credit cards through our secure payment partner, Stripe.</p>
          </div>

        </div>
      </div>
    </div>
  )
}
