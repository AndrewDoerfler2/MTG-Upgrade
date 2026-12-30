import type { ReactNode } from "react";
import { Link } from "react-router";
import { ApiError } from "../api/client";
import { errorMessage } from "../lib/format";

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <div className="spinner-wrap" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return <Spinner label={label} />;
}

export function ErrorMessage({ error, onRetry, title = "Something went wrong" }: {
  error: unknown;
  onRetry?: () => void;
  title?: string;
}) {
  const message = errorMessage(error, "Something went wrong.");
  return (
    <div className="state state--error" role="alert">
      <p className="state__title">{title}</p>
      <p className="state__body">{message}</p>
      {onRetry ? (
        <button type="button" className="btn btn--ghost" onClick={onRetry}>
          Try again
        </button>
      ) : null}
    </div>
  );
}

/** Inline error for form and action failures. Renders nothing when there is no message. */
export function InlineError({ message }: { message: string | null | undefined }) {
  if (!message) return null;
  return (
    <p className="inline-error" role="alert">
      {message}
    </p>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state state--empty">
      <p className="state__title">{title}</p>
      {children ? <div className="state__body">{children}</div> : null}
    </div>
  );
}

export function NotFound({ what }: { what: string }) {
  return (
    <EmptyState title={`${what} not found`}>
      <p>It may not exist, or you may not have access to it.</p>
      <p>
        <Link to="/">Back to home</Link>
      </p>
    </EmptyState>
  );
}

/** Shows a not-found state for 404 errors and the generic error state otherwise. */
export function LoadError({ error, onRetry, what }: { error: unknown; onRetry: () => void; what: string }) {
  if (error instanceof ApiError && error.status === 404) return <NotFound what={what} />;
  return <ErrorMessage error={error} onRetry={onRetry} />;
}

export function Avatar({ name, src, size = "md" }: { name: string; src?: string | null; size?: "sm" | "md" | "lg" }) {
  const letter = name.trim().charAt(0).toUpperCase() || "?";
  return (
    <span className={`avatar avatar--${size}`} aria-hidden="true">
      {src ? <img src={src} alt="" /> : letter}
    </span>
  );
}

export function PageHeader({ title, lead, actions }: { title: string; lead?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1 className="page-title">{title}</h1>
        {lead ? <p className="page-lead">{lead}</p> : null}
      </div>
      {actions ? <div className="page-actions">{actions}</div> : null}
    </header>
  );
}
