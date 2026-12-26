import { useEffect, useRef, type ReactNode } from "react";

interface UnsavedChangesDialogProps {
  children: ReactNode;
  onCancel: () => void;
}

export function UnsavedChangesDialog({
  children,
  onCancel,
}: UnsavedChangesDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const previous = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLElement>("[data-dialog-cancel]")?.focus();
    return () => {
      if (dialog.open) dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog
      className="dialog-card unsaved-changes-dialog"
      ref={ref}
      aria-label="Unsaved changes"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      {children}
    </dialog>
  );
}
