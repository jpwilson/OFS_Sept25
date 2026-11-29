import { useSeoHead, pageDescriptor } from '../content/useSeoHead.js'
import styles from './Blog.module.css'

const BLOG_PAGE = pageDescriptor({
  path: '/blog',
  title: "What's New - Our Family Socials",
  description: 'New features and updates in Our Family Socials, newest first.'
})

const posts = [
  {
    date: 'November 2026',
    title: 'Continue with Google',
    description: 'Sign up and log in with your Google account. No new password to remember: choose "Continue with Google" and you are in.'
  },
  {
    date: 'November 2026',
    title: 'A brand new look',
    description: 'Our Family Socials is brighter, cleaner and easier to use on every screen. A story with places gets its own journey map, every story with a place has its pin on the family map, and starting a new story from your photos takes just a few taps.'
  },
  {
    date: 'July 2026',
    title: 'Smart Import',
    description: 'Add a whole bunch of photos from your phone at once, and Smart Import sorts them into albums for you: the vacations, the birthdays, the weekends. Pick an album and AI Create writes its first draft.'
  },
  {
    date: 'March 2026',
    title: 'AI Create',
    description: 'Add your photos, then type or simply say what happened, and AI Create writes the story: a title, section headings and a caption for every photo. Choose Quick Publish, AI Draft or AI Interview, where it asks you a few questions first.'
  },
  {
    date: 'February 2026',
    title: 'AI Assist',
    description: 'Create events faster with AI! Upload your photos, optionally describe what happened (type or use voice), and let AI write the story. AI Assist analyzes your photos, reads GPS and timestamp data, and generates a complete event with captions. Available to Pro and trial users.'
  },
  {
    date: 'February 2026',
    title: 'Replies and reactions',
    description: 'Reply to a comment and keep the conversation together, and react to photos and comments with more than just a like.'
  },
  {
    date: 'January 2026',
    title: 'Family Tree',
    description: 'Visualize your family connections with our new interactive Family Tree feature. See how everyone in your family is connected, add relationships, and explore your family structure in a beautiful tree view.'
  },
  {
    date: 'January 2026',
    title: 'Quick Add',
    description: 'Capture moments instantly with Quick Add. Snap a photo, add a quick title, and publish in seconds. Perfect for when you want to share a moment without writing a full event. Your photos\' GPS data is automatically used for location.'
  },
  {
    date: 'December 2025',
    title: 'Map & Timeline Views',
    description: 'Explore your family memories in new ways! The Map view shows all your events on an interactive map based on where they happened. The Timeline view lets you scroll through events chronologically. Switch between Feed, Map, and Timeline views from the main page.'
  },
  {
    date: 'December 2025',
    title: 'Photo Galleries & Lightbox',
    description: 'Events now support beautiful photo galleries. Upload multiple photos and videos to any event. Click any image to open a full-screen lightbox with swipe navigation and image counter.'
  },
  {
    date: 'November 2025',
    title: 'Groups & Privacy',
    description: 'Organize your family into groups. Create groups for immediate family, extended family, or any custom grouping. Share events with specific groups to control who sees what.'
  },
  {
    date: 'November 2025',
    title: 'Launch',
    description: 'Our Family Socials is live! A private social network designed for families. Share life events, photos, and stories with your closest family members. No ads, no algorithms, just family.'
  }
]

export default function Blog() {
  useSeoHead(BLOG_PAGE)
  return (
    <div className={styles.container}>
      <div className={styles.content}>
        <h1 className={styles.title}>What's New in OFS</h1>
        <p className={styles.subtitle}>Recent features and updates</p>

        <div className={styles.posts}>
          {posts.map((post, i) => (
            <div key={i} className={styles.post}>
              <span className={styles.date}>{post.date}</span>
              <h2 className={styles.postTitle}>{post.title}</h2>
              <p className={styles.postDescription}>{post.description}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
