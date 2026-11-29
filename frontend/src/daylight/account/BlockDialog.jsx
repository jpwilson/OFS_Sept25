// The one block dialog and the one unblock dialog (the follow contract, 29 November 2026).
// The request card and the profile show BlockDialog; the profile and Settings show
// UnblockDialog. They only ask: the caller makes the call (account/blocking.js), keeps busy,
// and says what went wrong in its own place (the card's error line, a toast, a row).
//   <BlockDialog open first="Susie" busy onCancel onConfirm />
//   <UnblockDialog open first="Rex" busy onCancel onConfirm />
import { Button } from '../ui/Button.jsx'
import { Dialog } from '../ui/Dialog.jsx'
import { W } from './blockWords.js'
import s from './kit.module.css'

function Ask({ open, title, body, yes, danger, busy, onCancel, onConfirm, ui }) {
  return (
    <Dialog
      open={open}
      onClose={busy ? () => {} : onCancel}
      title={title}
      actions={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            {W.notNow}
          </Button>
          <Button variant={danger ? 'danger' : 'solid'} busy={busy} onClick={onConfirm} data-ui={ui}>
            {yes}
          </Button>
        </>
      }
    >
      <p className={s.dialogText}>{body}</p>
    </Dialog>
  )
}

export function BlockDialog({ open, first, busy, onCancel, onConfirm }) {
  return <Ask open={open} title={W.blockTitle(first)} body={W.blockBody(first)} yes={W.blockYes} danger busy={busy} onCancel={onCancel} onConfirm={onConfirm} ui="block-confirm" />
}

export function UnblockDialog({ open, first, busy, onCancel, onConfirm }) {
  return <Ask open={open} title={W.unblockTitle(first)} body={W.unblockBody(first)} yes={W.unblockYes} busy={busy} onCancel={onCancel} onConfirm={onConfirm} ui="unblock-confirm" />
}
