// The bell's badge (rails, round/account-1; the Notifications batch, plan B "B2", owns it
// from here). The Shell reads the badge only through useBell(), so that batch can count
// requests and new stories here without editing Shell.jsx.
//   useBell() -> {count}     today: GET /users/me/notification-counts .total (30s poll)
import { useNotificationCounts } from './data.js'

export function useBell() {
  const counts = useNotificationCounts()
  return { count: counts.total || 0 }
}
