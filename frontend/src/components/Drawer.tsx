import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

export interface DrawerProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}

/**
 * Accessible Swiss-editorial contextual drawer (`UI-00`).
 * Supports Escape dismissal, backdrop click dismissal, and focus restoration.
 */
export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: DrawerProps) {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="tts-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className="tts-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="tts-drawer__header">
          <div>
            <h2 className="tts-drawer__title">{title}</h2>
            {subtitle ? (
              <div
                className="mono"
                style={{ fontSize: "0.72rem", color: "var(--tts-muted-grey)" }}
              >
                {subtitle}
              </div>
            ) : null}
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="tts-btn-secondary"
            aria-label={`Close ${title}`}
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
            Close
          </button>
        </div>
        <div className="tts-drawer__body">{children}</div>
      </aside>
    </div>
  );
}
