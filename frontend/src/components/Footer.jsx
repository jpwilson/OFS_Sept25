import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import styles from './Footer.module.css'

function Footer() {
  const currentYear = new Date().getFullYear()
  const { user } = useAuth()

  return (
    <footer className={styles.footer}>
      <div className={styles.content}>
        <div className={styles.section}>
          <h3>Our Family Socials</h3>
          <p>Share your stories, preserve memories, and stay connected with the people who matter most.</p>
          <p>Built for families who value their shared experiences.</p>
        </div>

        <div className={styles.section}>
          <h3>Explore</h3>
          <ul className={styles.links}>
            {user ? (
              <>
                <li><Link to="/feed">Feed</Link></li>
                <li><Link to="/create">Create Event</Link></li>
                <li><Link to={`/profile/${user.username}`}>Your Profile</Link></li>
              </>
            ) : (
              <>
                <li><Link to="/login">Log in</Link></li>
                <li><Link to="/login?signup=true">Start free</Link></li>
              </>
            )}
            <li><Link to="/pricing">Pricing</Link></li>
          </ul>
        </div>

        <div className={styles.section}>
          <h3>Learn</h3>
          <ul className={styles.links}>
            <li><Link to="/features">Features</Link></li>
            <li><Link to="/alternatives">Why Our Family Socials</Link></li>
            <li><Link to="/compare/how-to-share-photos-privately">Share kids' photos privately</Link></li>
            <li><Link to="/about">About</Link></li>
          </ul>
        </div>

        <div className={styles.section}>
          <h3>Support</h3>
          <ul className={styles.links}>
            <li><Link to="/faq">Help Center</Link></li>
            <li><Link to="/privacy">Privacy Policy</Link></li>
            <li><Link to="/terms">Terms of Service</Link></li>
            <li><Link to="/contact">Contact Us</Link></li>
          </ul>
        </div>
      </div>

      <div className={styles.bottom}>
        <div className={styles.copyright}>
          © {currentYear} Our Family Socials. All rights reserved.
        </div>
      </div>
    </footer>
  )
}

export default Footer