import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import type { ToastKind, ToastMessage } from '../types/telecom';

const ICONS: Record<ToastKind, typeof Info> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const COLORS: Record<ToastKind, string> = {
  success: 'border-emerald-500/40 text-emerald-500',
  error: 'border-rose-500/40 text-rose-500',
  warning: 'border-amber-500/40 text-amber-500',
  info: 'border-sky-500/40 text-sky-500',
};

interface ToastsProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function Toasts({ toasts, onDismiss }: ToastsProps) {
  if (!toasts.length) return null;
  return (
    <div className="pointer-events-none fixed right-3 top-28 z-[2000] flex w-[min(360px,calc(100vw-24px))] flex-col gap-2 sm:top-3">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.kind];
        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex gap-2.5 rounded-xl border bg-panel/95 p-3 shadow-panel backdrop-blur-xl animate-toast-in ${COLORS[toast.kind]}`}
            role="status"
          >
            <Icon size={17} className="mt-0.5 shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold text-primary">{toast.title}</div>
              {toast.detail && <div className="mt-0.5 text-[11px] leading-snug text-secondary">{toast.detail}</div>}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="h-5 shrink-0 text-placeholder transition hover:text-primary"
              aria-label="Dismiss notification"
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
