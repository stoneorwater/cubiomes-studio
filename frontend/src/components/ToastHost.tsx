import { CheckCircle2, AlertTriangle, Info } from 'lucide-react';

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export function ToastHost({ toasts }: { toasts: ToastMessage[] }) {
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className="toast-item glass-strong">
          {t.kind === 'success' && <CheckCircle2 size={15} color="#34d399" />}
          {t.kind === 'error' && <AlertTriangle size={15} color="#fb7185" />}
          {t.kind === 'info' && <Info size={15} color="#38bdf8" />}
          <span>{t.text}</span>
        </div>
      ))}
    </div>
  );
}
