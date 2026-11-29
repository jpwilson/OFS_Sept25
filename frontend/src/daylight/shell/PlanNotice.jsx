// The plan notice (rails, round/account-1; the Plan notice batch, plan B "B1", owns it from
// here). The Shell mounts this where it used to mount the classic TrialBanner, so that batch
// can replace the tall trial bars with one quiet row in this file alone. For now it renders
// the classic TrialBanner unchanged, so nothing a member sees has changed.
import TrialBanner from '../../components/TrialBanner.jsx'

export function PlanNotice() {
  return <TrialBanner />
}
