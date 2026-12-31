import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}

interface ToastBannerProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export function ToastBanner({ toast, onDismiss }: ToastBannerProps) {
  if (!toast) return null;

  const toneClasses =
    toast.tone === 'error'
      ? 'border-[#B91C1C]/30 bg-[#FEF2F2] text-[#991B1B]'
      : toast.tone === 'success'
        ? 'border-[#15803D]/25 bg-[#F0FDF4] text-[#166534]'
        : 'border-[#E4E3DC] bg-white text-[#181B18]';

  const Icon =
    toast.tone === 'error' ? AlertCircle : toast.tone === 'success' ? CheckCircle2 : Info;

  return (
    <div className="fixed right-4 bottom-20 z-50 max-w-md md:bottom-6" role="status" aria-live="polite">
      <div
        className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-sm transition-opacity ${toneClasses}`}
      >
        <Icon className="mt-0.5 h-4 w-4 shrink-0" />
        <p className="leading-snug">{toast.text}</p>
        <button
          type="button"
          onClick={onDismiss}
          className="ml-1 rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
          aria-label="Dismiss notification"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
