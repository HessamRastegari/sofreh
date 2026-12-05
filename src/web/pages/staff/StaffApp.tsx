import { createContext, useContext, useEffect } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router';
import { Monogram, Skeletons } from '../../components/States.tsx';
import { LangToggle, useI18n } from '../../i18n/i18n.tsx';
import { ThemeToggle } from '../../components/ThemeToggle.tsx';
import { api, ApiError } from '../../lib/api.ts';
import { useLoader } from '../../lib/hooks.ts';
import type { Me } from '../../lib/types.ts';
import type { StaffRole } from '../../../shared/orderStateMachine.ts';
import type { MessageKey } from '../../i18n/messages.ts';
import { Floor } from './Floor.tsx';
import { Kitchen } from './Kitchen.tsx';
import { MenuAdmin } from './MenuAdmin.tsx';
import { Tables } from './Tables.tsx';
import { Insights } from './Insights.tsx';
import { Checkout } from './Checkout.tsx';
import './staff.css';

const MeCtx = createContext<Me | null>(null);
export const useMe = () => useContext(MeCtx)!;

// Navigation mirrors server-side permissions. Hiding a link is convenience only:
// every endpoint behind these pages re-checks the role on the server.
const PAGES: { path: string; label: MessageKey; roles: StaffRole[] }[] = [
  { path: 'floor', label: 'navFloor', roles: ['owner', 'manager', 'waiter'] },
  { path: 'checkout', label: 'navCheckout', roles: ['owner', 'manager', 'cashier'] },
  { path: 'kitchen', label: 'navKitchen', roles: ['owner', 'manager', 'kitchen'] },
  { path: 'menu', label: 'navMenu', roles: ['owner', 'manager', 'kitchen'] },
  { path: 'tables', label: 'navTables', roles: ['owner', 'manager'] },
  { path: 'insights', label: 'navInsights', roles: ['owner', 'manager'] },
];

export default function StaffApp() {
  const { t, pick } = useI18n();
  const nav = useNavigate();
  const me = useLoader((signal) => api<Me>('/api/auth/me', { signal }), []);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) nav('/login', { replace: true });
  }, [me.error, nav]);

  if (!me.data) return <div className="surface-ox staff-shell"><div className="container" style={{ paddingTop: 100 }}><Skeletons n={3} /></div></div>;

  const role = me.data.user.role;
  const pages = PAGES.filter((p) => p.roles.includes(role));
  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    nav('/login', { replace: true });
  };

  return (
    <MeCtx.Provider value={me.data}>
      <div className="surface-ox staff-shell">
        <header className="staff-top">
          <div className="brandmark">
            <Monogram letter={me.data.tenant.nameEn.charAt(0)} />
            <span className="brandmark__divider" />
            <span className="brandmark__text">{pick(me.data.tenant, 'name')}</span>
          </div>
          <nav className="staff-tabs" aria-label="main">
            {pages.map((p) => (
              <NavLink key={p.path} to={`/app/${p.path}`} className={({ isActive }) => `staff-tab ${isActive ? 'is-active' : ''}`}>{t(p.label)}</NavLink>
            ))}
          </nav>
          <div className="staff-user">
            <span className="staff-user__name">{me.data.user.fullName} · <span className="muted">{t(`role_${role}` as MessageKey)}</span></span>
            <ThemeToggle />
            <LangToggle />
            <button className="topnav__link" onClick={logout}>{t('signOut')}</button>
          </div>
        </header>
        <main className="staff-main">
          <Routes>
            {pages.some((p) => p.path === 'floor') && <Route path="floor" element={<Floor />} />}
            {pages.some((p) => p.path === 'checkout') && <Route path="checkout" element={<Checkout />} />}
            {pages.some((p) => p.path === 'kitchen') && <Route path="kitchen" element={<Kitchen />} />}
            {pages.some((p) => p.path === 'menu') && <Route path="menu" element={<MenuAdmin />} />}
            {pages.some((p) => p.path === 'tables') && <Route path="tables" element={<Tables />} />}
            {pages.some((p) => p.path === 'insights') && <Route path="insights" element={<Insights />} />}
            <Route path="*" element={<Navigate to={`/app/${pages[0]!.path}`} replace />} />
          </Routes>
        </main>
      </div>
    </MeCtx.Provider>
  );
}
