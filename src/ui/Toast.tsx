import { useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';

export function Toast() {
  const toast = useAppStore((s) => s.toast);
  const setToast = useAppStore((s) => s.setToast);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast, setToast]);

  if (!toast) return null;

  return (
    <div
      className="fixed bottom-6 left-1/2 z-50 max-w-[min(92vw,28rem)] -translate-x-1/2 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)]/95 px-4 py-3 text-sm shadow-2xl backdrop-blur-md"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {toast}
    </div>
  );
}
