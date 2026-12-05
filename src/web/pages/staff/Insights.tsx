import { useState } from 'react';
import { ErrorState, Skeletons } from '../../components/States.tsx';
import { useToast } from '../../components/Toast.tsx';
import { useI18n } from '../../i18n/i18n.tsx';
import type { MessageKey } from '../../i18n/messages.ts';
import { api } from '../../lib/api.ts';
import { useDebounced, useEventStream, useLoader } from '../../lib/hooks.ts';
import { PageHead } from './Floor.tsx';

interface InsightsData {
  businessDay: string;
  today: { orders: number; paid: number; cancelled: number; active: number; revenue: number; avgPrep: number | null };
  daily: { day: string; revenue: number; orders: number }[];
  topItems: { menuItemId: string; nameFa: string; nameEn: string; qty: number; revenue: number }[];
  hourly: { hour: number; orders: number }[];
  eta: {
    models: { id: string; trainedAt: string; nTrain: number; nTest: number; maeModel: number; maeBaseline: number; active: boolean; trigger: 'seed' | 'manual' | 'auto' }[];
    live: { n: number; mae: number | null; maeBaseline: number | null; withinBandPct: number | null };
    sinceTraining: number;
    autoRetrainEvery: number;
  };
}

export function Insights() {
  const { t, money, num, pick, lang } = useI18n();
  const toast = useToast();
  const data = useLoader((signal) => api<InsightsData>('/api/insights', { signal }), []);
  const refresh = useDebounced(() => void data.reload(), 800);
  useEventStream('/api/stream', (e) => { if (e.type === 'order' || e.type === 'model') refresh(); });
  const [training, setTraining] = useState(false);

  const retrain = async () => {
    setTraining(true);
    try {
      const r = await api<{ trained: boolean; activated?: boolean; maeModel?: number; maeBaseline?: number; samples?: number; required?: number }>('/api/insights/eta/retrain', { method: 'POST' });
      if (!r.trained) toast(t('insInsufficient', { n: r.samples ?? 0, r: r.required ?? 0 }), 'error');
      else if (!r.activated) toast(t('insNotActivated'), 'error');
      else toast(t('insRetrained', { m: num(r.maeModel!, 2), b: num(r.maeBaseline!, 2) }), 'success');
      void data.reload();
    } catch { toast(t('errorGeneric'), 'error'); } finally { setTraining(false); }
  };

  if (data.error) return <div className="container-wide"><ErrorState error={data.error} onRetry={data.reload} /></div>;
  if (!data.data) return <div className="container-wide"><Skeletons n={3} h={140} /></div>;
  const d = data.data;
  const active = d.eta.models.find((m) => m.active);
  const dayLabel = (iso: string) => new Intl.DateTimeFormat(lang === 'fa' ? 'fa-IR' : 'en-US', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(iso));

  return (
    <div className="container-wide">
      <PageHead eyebrow={t('insEyebrow')} title={t('insTitle')} />

      <div className="kpis">
        <Kpi label={t('insRevenue')} value={money(d.today.revenue)} />
        <Kpi label={t('insOrders')} value={num(d.today.orders)} sub={`${num(d.today.paid)} ${t('status_paid')} · ${num(d.today.cancelled)} ${t('status_cancelled')}`} />
        <Kpi label={t('insActive')} value={num(d.today.active)} />
        <Kpi label={t('insAvgPrep')} value={d.today.avgPrep != null ? t('insMinutesShort', { n: num(d.today.avgPrep, 1) }) : '—'} />
      </div>

      <section className="panel panel--model">
        <div className="panel__head">
          <div>
            <p className="eyebrow" style={{ margin: 0, color: 'var(--pista-700)' }}>ML</p>
            <h2 className="serif panel__title">{t('insModelTitle')}</h2>
          </div>
          <button className="btn btn--gold" onClick={retrain} disabled={training}>{training ? <span className="spinner" /> : null}{t('insRetrain')}</button>
        </div>
        <p className="muted" style={{ maxWidth: '70ch', marginTop: 0 }}>{t('insModelBody')}</p>
        <div className="model-grid">
          <div className="model-stat">
            <div className="eyebrow">{active ? t('insModelActive') : t('insModelInactive')}</div>
            {active && (
              <div className="model-compare">
                <div><div className="model-big num">{num(active.maeModel, 2)}<small>′</small></div><div className="model-cap">{t('insMaeModel')}</div></div>
                <div className="model-vs">vs</div>
                <div><div className="model-big model-big--muted num">{num(active.maeBaseline, 2)}<small>′</small></div><div className="model-cap">{t('insMaeBaseline')}</div></div>
              </div>
            )}
          </div>
          <div className="model-stat">
            <div className="eyebrow">{t('insLive')}</div>
            {d.eta.live.n > 0 && d.eta.live.mae != null ? (
              <>
                <div className="model-compare">
                  <div><div className="model-big num">{num(d.eta.live.mae, 2)}<small>′</small></div><div className="model-cap">{t('insMaeModel')}</div></div>
                  <div><div className="model-big num">{num(d.eta.live.withinBandPct ?? 0)}<small>%</small></div><div className="model-cap">{t('insWithinBand')}</div></div>
                </div>
                <div className="model-cap">{t('insLiveN', { n: d.eta.live.n })}</div>
              </>
            ) : <p className="muted">{t('insLiveNone')}</p>}
          </div>
        </div>
        <p className="model-cap" style={{ marginTop: 14 }}>{t('insSince', { n: d.eta.sinceTraining, e: d.eta.autoRetrainEvery })}</p>
        <details className="model-history">
          <summary className="eyebrow">{t('insHistory')}</summary>
          <table className="dtable">
            <thead><tr><th>{t('insHistory')}</th><th>{t('insMaeModel')}</th><th>{t('insMaeBaseline')}</th><th>n</th><th /></tr></thead>
            <tbody>
              {d.eta.models.map((m) => (
                <tr key={m.id}>
                  <td className="num">{new Date(m.trainedAt).toLocaleString(lang === 'fa' ? 'fa-IR' : 'en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Tehran' })} · {t(`insTrigger_${m.trigger}` as MessageKey)}</td>
                  <td className="num">{num(m.maeModel, 2)}</td>
                  <td className="num">{num(m.maeBaseline, 2)}</td>
                  <td className="num">{num(m.nTrain)}/{num(m.nTest)}</td>
                  <td>{m.active && <span className="chip chip--ready">{t('insModelActive')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      </section>

      <div className="panels">
        <section className="panel">
          <h2 className="serif panel__title">{t('ins14Days')}</h2>
          <BarChart data={d.daily.map((x) => ({ label: dayLabel(x.day), value: x.revenue, tip: `${dayLabel(x.day)} · ${money(x.revenue)} · ${num(x.orders)} ${t('insOrders')}` }))} />
        </section>
        <section className="panel">
          <h2 className="serif panel__title">{t('insHourly')}</h2>
          <BarChart data={d.hourly.map((x) => ({ label: num(x.hour), value: x.orders, tip: `${num(x.hour)}:00 · ${num(x.orders)} ${t('insOrders')}` }))} />
        </section>
        <section className="panel">
          <h2 className="serif panel__title">{t('insTopItems')}</h2>
          <ol className="toplist">
            {d.topItems.map((i) => {
              const max = d.topItems[0]?.qty ?? 1;
              return (
                <li key={i.menuItemId}>
                  <div className="toplist__row"><span>{pick(i, 'name')}</span><span className="num">{num(i.qty)}</span></div>
                  <div className="toplist__bar"><span style={{ width: `${(i.qty / max) * 100}%` }} /></div>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="kpi">
      <div className="eyebrow kpi__label">{label}</div>
      <div className="kpi__value serif num">{value}</div>
      {sub && <div className="kpi__sub">{sub}</div>}
    </div>
  );
}

/** Single-series bar chart: one gold hue, rounded data-ends on the baseline, hover tooltip, table fallback for screen readers. */
function BarChart({ data }: { data: { label: string; value: number; tip: string }[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  const W = 600, H = 180, pad = 22, gap = 2;
  const bw = (W - gap * (data.length - 1)) / Math.max(1, data.length);
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H + pad}`} role="img" aria-hidden="true" preserveAspectRatio="none" style={{ direction: 'ltr' }}>
        {[0.5, 1].map((f) => <line key={f} x1="0" x2={W} y1={H - H * f * 0.92} y2={H - H * f * 0.92} style={{ stroke: 'rgba(var(--ink-rgb),0.08)' }} strokeWidth="1" />)}
        <line x1="0" x2={W} y1={H} y2={H} style={{ stroke: 'rgba(var(--ink-rgb),0.25)' }} strokeWidth="1" />
        {data.map((d, i) => {
          const h = Math.max(d.value > 0 ? 2 : 0, (d.value / max) * H * 0.92);
          const x = i * (bw + gap);
          return (
            <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={x} y={0} width={bw} height={H} fill="transparent" />
              <path d={roundedTop(x, H - h, bw, h, Math.min(4, bw / 2))} style={{ fill: hover === null || hover === i ? 'var(--pista-700)' : 'color-mix(in srgb, var(--pista-700) 45%, transparent)' }} />
              {(data.length <= 14 || i % 3 === 0) && <text x={x + bw / 2} y={H + 15} textAnchor="middle" fontSize="10" style={{ fill: 'rgba(var(--ink-rgb),0.6)' }}>{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hover !== null && data[hover] && <div className="chart__tip" style={{ left: `${((hover + 0.5) / data.length) * 100}%` }}>{data[hover]!.tip}</div>}
      <table className="sr-only"><tbody>{data.map((d, i) => <tr key={i}><td>{d.tip}</td></tr>)}</tbody></table>
    </div>
  );
}

function roundedTop(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return '';
  const rr = Math.min(r, h);
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`;
}
