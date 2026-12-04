import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { GoldFlakes } from '../components/GoldFlakes.tsx';
import { TopNav } from '../components/TopNav.tsx';
import { useI18n } from '../i18n/i18n.tsx';
import { api, ApiError } from '../lib/api.ts';

const DEMO_ACCOUNTS = [
  ['owner@zarrin.example', 'role_owner'], ['manager@zarrin.example', 'role_manager'], ['waiter@zarrin.example', 'role_waiter'], ['kitchen@zarrin.example', 'role_kitchen'],
  ['owner@naranj.example', 'role_owner'], ['waiter@naranj.example', 'role_waiter'], ['kitchen@naranj.example', 'role_kitchen'],
] as const;

export function Login() {
  const { t } = useI18n();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [demo, setDemo] = useState<string | null>(null);

  useEffect(() => {
    api('/api/auth/me').then(() => nav('/app', { replace: true }), () => {});
    api<{ demoPassword: string | null }>('/api/demo').then((d) => setDemo(d.demoPassword), () => setDemo(null));
  }, [nav]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/api/auth/login', { body: { email, password } });
      nav('/app', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError && err.status === 401 ? t('loginInvalid') : err instanceof ApiError && err.status === 429 ? t('loginRateLimited') : err instanceof ApiError && err.code === 'network' ? t('errorNetwork') : t('errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="surface-ox" style={{ minHeight: '100svh', position: 'relative', overflow: 'hidden' }}>
      <GoldFlakes count={26} />
      <TopNav />
      <div className="container" style={{ position: 'relative', zIndex: 3, display: 'grid', gap: 40, paddingTop: 'calc(var(--nav-h) + 8svh)', paddingBottom: 60, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 380px), 1fr))', alignItems: 'start' }}>
        <div>
          <p className="eyebrow">{t('loginEyebrow')}</p>
          <h1 className="display display--rose" style={{ fontSize: 'clamp(56px, 9vw, 130px)' }}>{t('loginTitle')}</h1>
        </div>
        <form onSubmit={submit} style={{ display: 'grid', gap: 16, maxWidth: 440 }} noValidate>
          <div className="field">
            <label htmlFor="email">{t('email')}</label>
            <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
          </div>
          <div className="field">
            <label htmlFor="password">{t('password')}</label>
            <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
          </div>
          {error && <p role="alert" style={{ margin: 0, color: '#f4b4b9' }}>{error}</p>}
          <button className="btn btn--gold btn--lg" disabled={busy || !email || !password}>{busy ? <span className="spinner" /> : null}{t('loginSubmit')}</button>
          {demo && (
            <details style={{ marginTop: 8 }}>
              <summary className="eyebrow" style={{ cursor: 'pointer' }}>{t('loginDemo', { pw: demo })}</summary>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                {DEMO_ACCOUNTS.map(([e, role]) => (
                  <button type="button" key={e} className="btn btn--sm btn--ghost-light" style={{ textTransform: 'none', letterSpacing: 0 }} onClick={() => { setEmail(e); setPassword(demo); }} dir="ltr">
                    {e.split('@')[1]!.split('.')[0]} · {t(role)}
                  </button>
                ))}
              </div>
            </details>
          )}
        </form>
      </div>
    </main>
  );
}
