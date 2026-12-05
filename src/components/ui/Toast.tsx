import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { cn } from '../../utils/format';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastMessage {
  id: string;
  title: string;
  description?: string;
  variant?: 'success' | 'warning' | 'error' | 'info';
  loading?: boolean;
  action?: ToastAction;
}

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
  position?: 'top-right' | 'bottom-right';
}

export function ToastContainer({
  toasts,
  onDismiss,
  position = 'top-right',
}: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className={cn(
        'pointer-events-none fixed z-50 flex w-full max-w-sm flex-col gap-2',
        position === 'top-right' ? 'top-14 right-4' : 'right-5 bottom-5',
      )}
      aria-live="polite"
      aria-label="Notifications"
    >
      {toasts.map((toast) => {
        const variant = toast.variant ?? 'info';
        return (
          <div
            key={toast.id}
            role="status"
            className={cn(
              'pointer-events-auto flex items-start gap-3 rounded-xl border px-3.5 py-3 shadow-lg shadow-slate-900/10 backdrop-blur-md transition-all duration-200 ease-out animate-in fade-in slide-in-from-right-4',
              variant === 'success' &&
                'border-emerald-200 bg-emerald-50/95 text-emerald-950',
              variant === 'warning' &&
                'border-amber-300 bg-amber-50/95 text-amber-950',
              variant === 'error' &&
                'border-rose-200 bg-rose-50/95 text-rose-950',
              variant === 'info' &&
                'border-slate-200 bg-white/95 text-slate-900',
            )}
          >
            <div className="mt-0.5 shrink-0">
              {toast.loading ? (
                <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
              ) : variant === 'success' ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : variant === 'warning' ? (
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              ) : variant === 'error' ? (
                <AlertCircle className="h-4 w-4 text-rose-600" />
              ) : (
                <Info className="h-4 w-4 text-indigo-600" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold leading-snug">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-600">
                  {toast.description}
                </p>
              )}
              {toast.action && (
                <button
                  type="button"
                  onClick={toast.action.onClick}
                  className="mt-2 inline-flex h-6 items-center rounded-md border border-amber-300 bg-amber-100 px-2.5 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                >
                  {toast.action.label}
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
