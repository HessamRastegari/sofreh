import { useState } from 'react';
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useToast } from '../../components/Toast.tsx';
import { Modal } from '../../components/Modal.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import { api } from '../../lib/api.ts';
import { useLoader } from '../../lib/hooks.ts';
import { PageHead } from './Floor.tsx';

interface Table { id: string; label: string; seats: number; active: boolean; url: string }

export function Tables() {
  const { t } = useI18n();
  const toast = useToast();
  const tables = useLoader((signal) => api<{ tables: Table[] }>('/api/tables', { signal }), []);
  const [confirm, setConfirm] = useState<Table | null>(null);
  const [bust, setBust] = useState(0);

  const rotate = async (tb: Table) => {
    try {
      await api(`/api/tables/${tb.id}/rotate-qr`, { method: 'POST' });
      toast(t('tablesRotated'), 'success');
      setConfirm(null);
      setBust(Date.now());
      void tables.reload();
    } catch { toast(t('errorGeneric'), 'error'); }
  };

  return (
    <div className="container-wide">
      <PageHead eyebrow={t('tablesEyebrow')} title={t('navTables')} />
      {tables.error ? <ErrorState error={tables.error} onRetry={tables.reload} /> : !tables.data ? <Skeletons n={2} h={220} /> : (
        <div className="tables-grid">
          {tables.data.tables.map((tb) => (
            <article key={tb.id} className="tcard">
              <div className="tcard__qr"><img src={`/api/tables/${tb.id}/qr.svg?v=${bust}`} alt={t('table', { label: tb.label })} loading="lazy" /></div>
              <div className="tcard__meta">
                <div className="serif" style={{ fontSize: 22 }}>{t('table', { label: tb.label })}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>{t('tablesSeats', { n: tb.seats })}</div>
              </div>
              <div className="tcard__actions">
                <a className="btn btn--sm btn--ghost-light" href={tb.url} target="_blank" rel="noreferrer">{t('tablesOpen')}</a>
                <button className="btn btn--sm btn--danger" onClick={() => setConfirm(tb)}>{t('tablesRotate')}</button>
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal open={!!confirm} onClose={() => setConfirm(null)} title={t('tablesRotate')}>
        {confirm && (
          <div style={{ display: 'grid', gap: 16 }}>
            <p style={{ margin: 0 }}>{t('tablesRotateConfirm', { label: confirm.label })}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button className="btn btn--ghost-light" onClick={() => setConfirm(null)}>{t('cancel')}</button>
              <button className="btn btn--danger" onClick={() => rotate(confirm)}>{t('confirm')}</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
