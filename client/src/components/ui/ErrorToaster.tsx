'use client';

import React, { useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import { NOTIFY_ERROR_EVENT, NotifyErrorDetail } from '@/lib/notify';

const AUTO_DISMISS_MS = 5000;

export const ErrorToaster: React.FC = () => {
  const [toasts, setToasts] = useState<NotifyErrorDetail[]>([]);

  useEffect(() => {
    const onError = (e: Event) => {
      const detail = (e as CustomEvent<NotifyErrorDetail>).detail;
      if (!detail?.message) return;
      setToasts((prev) => [...prev.filter((t) => t.message !== detail.message), detail].slice(-3));
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== detail.id));
      }, AUTO_DISMISS_MS);
    };
    window.addEventListener(NOTIFY_ERROR_EVENT, onError);
    return () => window.removeEventListener(NOTIFY_ERROR_EVENT, onError);
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 left-4 sm:left-auto z-[100] flex flex-col gap-2 sm:w-[380px]" role="alert" aria-live="assertive">
      {toasts.map((t) => (
        <div
          key={t.id}
          className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/80 border border-rose-200 dark:border-rose-800/70 text-rose-800 dark:text-rose-200 text-xs font-semibold shadow-lg animate-in fade-in slide-in-from-bottom-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-px text-rose-500 dark:text-rose-400" />
          <span className="flex-1 leading-relaxed">{t.message}</span>
          <button
            type="button"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className="shrink-0 text-rose-400 hover:text-rose-600 dark:hover:text-rose-200 cursor-pointer"
            aria-label="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

export default ErrorToaster;
