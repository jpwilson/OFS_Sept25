// The admin page, /admin, superuser only (App.jsx's SuperuserRoute still guards it). Owner:
// ADMIN. docs/app/ADMIN-ANALYTICS.md "Page". App.jsx imports this file directly (it is not
// a seam any more): the classic admin pages are gone, so both looks show the new admin page,
// lazily, so its code loads only when /admin opens.
import { lazy } from 'react'
import { DaylightPage } from './shared.jsx'

const AdminPage = lazy(() => import('../admin/AdminPage.jsx'))

export default function AdminDashboard(props) {
  return <DaylightPage pkg="admin" name="Admin"><AdminPage {...props} /></DaylightPage>
}
