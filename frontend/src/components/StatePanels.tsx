import { AlertCircle, Inbox, Loader2, RefreshCw } from "lucide-react";

export function LoadingState({ message }: { message: string }) {
  return (
    <div className="tts-state-box" role="status" aria-live="polite">
      <Loader2 size={22} aria-hidden="true" />
      <div>{message}</div>
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="tts-state-box" role="status">
      <Inbox size={22} aria-hidden="true" />
      <strong>{title}</strong>
      <span>{description}</span>
    </div>
  );
}

export function ErrorState({
  code,
  message,
  onRetry,
}: {
  code?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="tts-callout tts-callout--critical" role="alert">
      <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
        <AlertCircle size={18} aria-hidden="true" />
        <strong>{code ? `Error (${code})` : "Operation Failed"}</strong>
      </div>
      <p style={{ margin: "0.4rem 0 0" }}>{message}</p>
      {onRetry ? (
        <button
          type="button"
          className="tts-btn-secondary"
          onClick={onRetry}
          style={{ marginTop: "0.65rem" }}
        >
          <RefreshCw size={14} aria-hidden="true" />
          Retry Request
        </button>
      ) : null}
    </div>
  );
}
