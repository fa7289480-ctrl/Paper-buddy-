import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';

export interface ToastItem {
  id: string;
  message: string;
  tone: 'success' | 'error' | 'info';
}

export const ToastContainer: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}> = ({ toasts, onDismiss }) => {
  if (!toasts.length) return null;
  return (
    <div
      className="fixed bottom-4 right-4 z-[80] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          role="status"
          className="pointer-events-auto flex items-center gap-2.5 rounded-xl border border-[#080925]/15 bg-white px-4 py-3 text-sm text-[#080925] shadow-md dark:border-white/15 dark:bg-[#10132C] dark:text-white transition-all"
        >
          {toast.tone === 'success' && (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#080925] dark:text-white" />
          )}
          {toast.tone === 'error' && (
            <AlertCircle className="h-4 w-4 shrink-0 text-[#991B1B] dark:text-[#FCA5A5]" />
          )}
          {toast.tone === 'info' && (
            <Info className="h-4 w-4 shrink-0 text-[#282828] dark:text-white/80" />
          )}
          <span className="flex-1 leading-snug">{toast.message}</span>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="shrink-0 rounded-lg p-1.5 text-[#282828]/60 hover:bg-[#080925]/5 hover:text-[#080925] dark:text-white/60 dark:hover:bg-white/10 dark:hover:text-white transition-colors"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
