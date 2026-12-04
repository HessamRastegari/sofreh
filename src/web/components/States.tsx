import { useI18n } from '../i18n/i18n.tsx';
import { ApiError } from '../lib/api.ts';

export function ErrorState({ error, onRetry }: { error: Error; onRetry?: () => void }) {
  const { t } = useI18n();
  const msg = error instanceof ApiError && error.code === 'network' ? t('errorNetwork') : t('errorGeneric');
  return (
    <div className="state-block" role="alert">
      <div className="serif">{msg}</div>
      {onRetry && <button className="btn btn--ghost-light" onClick={onRetry}>{t('retry')}</button>}
    </div>
  );
}

export function EmptyState({ title, body }: { title: string; body?: string }) {
  return (
    <div className="state-block">
      <div className="serif">{title}</div>
      {body && <p className="muted" style={{ margin: 0 }}>{body}</p>}
    </div>
  );
}

export function Skeletons({ n = 3, h = 120 }: { n?: number; h?: number }) {
  return (
    <div style={{ display: 'grid', gap: 12 }} aria-busy="true">
      {Array.from({ length: n }, (_, i) => <div key={i} className="skeleton" style={{ height: h }} />)}
    </div>
  );
}

export function Monogram({ letter = 'S' }: { letter?: string }) {
  return <span className="monogram" aria-hidden="true">{letter}</span>;
}
