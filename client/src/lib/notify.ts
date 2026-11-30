// Lightweight app-wide error notifications.
// Call notifyError(err, 'fallback text') from anywhere; <ErrorToaster /> (mounted in the root layout) renders it.

export const NOTIFY_ERROR_EVENT = 'retroflow_notify_error';

export interface NotifyErrorDetail {
  id: number;
  message: string;
}

/** Extracts the most useful human-readable message from an API/JS error. */
export function getErrorMessage(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const e = err as any;
  const msg = e?.response?.data?.message || e?.message;
  return typeof msg === 'string' && msg.trim() ? msg : fallback;
}

/** Shows an error toast with the server's message (or the fallback). */
export function notifyError(err: unknown, fallback?: string): void {
  if (typeof window === 'undefined') return;
  const detail: NotifyErrorDetail = { id: Date.now() + Math.random(), message: getErrorMessage(err, fallback) };
  window.dispatchEvent(new CustomEvent<NotifyErrorDetail>(NOTIFY_ERROR_EVENT, { detail }));
}
