import { Button } from '../ui/Button.jsx'
import { EmptyState } from '../ui/EmptyState.jsx'

/**
 * <LoadError onRetry={reload} retrying={loading} title="Your payments did not load." />
 * What an account page shows when a load failed, never an empty list (FOUNDATION rule 8).
 * An EmptyState in its error tone with Try again. Prove it in sample mode with
 * /__fx/fail?path=<route>, or a scene's `fail` list.
 */
export function LoadError({ title = 'This did not load.', body = 'Something went wrong on our side or with the connection. Try again in a moment.', onRetry, retrying, as = 'h2', className }) {
  return (
    <div data-ui="load-error" className={className}>
      <EmptyState
        tone="error"
        icon="warning"
        as={as}
        title={title}
        body={body}
        action={onRetry ? <Button onClick={onRetry} busy={retrying}>Try again</Button> : null}
      />
    </div>
  )
}
