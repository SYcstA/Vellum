import { useEffect, useRef } from "react";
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
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) {
      setTimeout(() => confirmRef.current?.focus(), 50);
    }
  }, [open]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (open && e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <Dialog title={title} actions={<>
      <button onClick={onCancel} className={`${PLAIN} ${LARGE}`}>{cancelLabel}</button>
      {secondaryLabel && onSecondary && <button onClick={onSecondary} className={`${SOFT_DANGER} ${LARGE}`}>{secondaryLabel}</button>}
      <button ref={confirmRef} onClick={onConfirm} className={`${confirmTone === "primary" ? MAIN : DANGER} ${LARGE}`}>{confirmLabel}</button>
    </>}>
      <p className="text-[13px] leading-relaxed text-white/70">{message}</p>
    </Dialog>
  );
}

export default ConfirmModal;
