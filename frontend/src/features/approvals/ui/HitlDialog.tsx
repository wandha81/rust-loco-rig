"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

/**
 * The shared in-page dialog for human-in-the-loop decisions.
 *
 * It uses the native `<dialog>` element with `showModal()`, so focus trapping, Escape and
 * the inert background come from the platform rather than a hand-rolled focus manager.
 * Clicking the backdrop closes it, and the caller keeps ownership of what closing means.
 *
 * The dialog is mounted once and toggled by `open`, which lets a page keep its decision
 * state while the dialog comes and goes.
 */
export function HitlDialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "lg",
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  size?: "md" | "lg" | "xl";
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const handleCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    dialog.addEventListener("cancel", handleCancel);
    return () => dialog.removeEventListener("cancel", handleCancel);
  }, [onClose]);

  const width = size === "xl" ? "max-w-5xl" : size === "md" ? "max-w-lg" : "max-w-3xl";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose();
      }}
      className={`m-auto w-[calc(100vw-2rem)] ${width} rounded-2xl border border-line bg-surface p-0 text-ink shadow-float [&::backdrop]:bg-ink/45 [&::backdrop]:backdrop-blur-sm`}
    >
      <div className="flex max-h-[85dvh] flex-col overflow-hidden">
        <header className="flex items-start justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display text-lg font-bold tracking-tight text-ink">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="mt-1 text-[12px] leading-relaxed text-ink-2">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="grid size-8 shrink-0 place-items-center rounded-full text-ink-3 transition-colors hover:bg-paper hover:text-ink"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>

        <div className="thin-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">{children}</div>

        {footer && <footer className="border-t border-line px-4 py-3 sm:px-5">{footer}</footer>}
      </div>
    </dialog>
  );
}
