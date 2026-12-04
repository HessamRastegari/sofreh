import { useEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '../i18n/i18n.tsx';
import './modal.css';

export function Modal({ open, onClose, title, children, variant = 'dialog' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; variant?: 'dialog' | 'sheet' }) {
  const ref = useRef<HTMLDialogElement>(null);
  const { t } = useI18n();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`modal modal--${variant}`} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }} aria-label={title}>
      {open && (
        <div className="modal__inner">
          <header className="modal__head">
            <h2 className="serif modal__title">{title}</h2>
            <button type="button" className="modal__x" onClick={onClose} aria-label={t('close')}>×</button>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}
