import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { GoldFlakes } from '../components/GoldFlakes.tsx';
import { TopNav } from '../components/TopNav.tsx';
import { useI18n } from '../i18n/i18n.tsx';
import { api, ApiError } from '../lib/api.ts';

const DEMO_ACCOUNTS = [
  ['owner@zarrin.example', 'role_owner'], ['manager@zarrin.example', 'role_manager'], ['waiter@zarrin.example', 'role_waiter'], ['kitchen@zarrin.example', 'role_kitchen'], ['cashier@zarrin.example', 'role_cashier'],
  ['owner@naranj.example', 'role_owner'], ['waiter@naranj.example', 'role_waiter'], ['kitchen@naranj.example', 'role_kitchen'], ['cashier@naranj.example', 'role_cashier'],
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
    <main className="login">
      <TopNav solid />
      <div className="login__media">
        <img src="/media/landing/hero.jpg" alt="" />
        <GoldFlakes count={12} />
        <div className="login__quote">
          <p className="eyebrow">{t('loginEyebrow')}</p>
          <h1 className="display login__title">{t('loginTitle')}</h1>
        </div>
      </div>
      <div className="login__panel">
        <form onSubmit={submit} className="login__form" noValidate>
          <div className="field">
            <label htmlFor="email">{t('email')}</label>
            <input id="email" className="input" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} dir="ltr" />
          </div>
          <div className="field">
            <label htmlFor="password">{t('password')}</label>
            <input id="password" className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} dir="ltr" />
          </div>
          {error && <p role="alert" className="login__error">{error}</p>}
          <button className="btn btn--gold btn--lg btn--block" disabled={busy || !email || !password}>{busy ? <span className="spinner" /> : null}{t('loginSubmit')}</button>
          {demo && (
            <details className="login__demo">
              <summary>{t('loginDemo', { pw: demo })}</summary>
              <div className="login__accounts">
                {DEMO_ACCOUNTS.map(([e, role]) => (
                  <button type="button" key={e} className="login__account" onClick={() => { setEmail(e); setPassword(demo); }}>
                    <span dir="ltr">{e.split('@')[1]!.split('.')[0]}</span>
                    <span>{t(role)}</span>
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
