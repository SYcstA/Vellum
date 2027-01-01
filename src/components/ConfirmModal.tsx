import { Dialog } from "./Overlay";
import { DANGER, LARGE, MAIN, PLAIN, SOFT_DANGER } from "./ui";

type ConfirmModalProps = {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Optional middle action (e.g. "Discard"), shown between Cancel and Confirm. */
  secondaryLabel?: string;
  onSecondary?: () => void;
  /** "danger" (default, red) or "primary" (indigo) for the confirm button. */
  confirmTone?: "danger" | "primary";
  /** Starts on Cancel: for an answer that deletes a lot. */
  careful?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
};

function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Delete",
  cancelLabel = "Cancel",
  secondaryLabel,
  onSecondary,
  confirmTone = "danger",
  careful = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  return (
    <Dialog title={title} onClose={onCancel} actions={<>
      <button autoFocus={careful} onClick={onCancel} className={`${PLAIN} ${LARGE}`}>{cancelLabel}</button>
      {secondaryLabel && onSecondary && <button onClick={onSecondary} className={`${SOFT_DANGER} ${LARGE}`}>{secondaryLabel}</button>}
      <button autoFocus={!careful} onClick={onConfirm} className={`${confirmTone === "primary" ? MAIN : DANGER} ${LARGE}`}>{confirmLabel}</button>
    </>}>
      <p className="text-[13px] leading-relaxed text-white/70">{message}</p>
    </Dialog>
  );
}

export default ConfirmModal;
