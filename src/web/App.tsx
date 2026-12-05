import { lazy, Suspense } from 'react';
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router';
import { I18nProvider, useI18n } from './i18n/i18n.tsx';
import { ToastProvider } from './components/Toast.tsx';
import { Landing } from './pages/Landing.tsx';
import { GuestTable } from './pages/guest/GuestTable.tsx';
import { Login } from './pages/Login.tsx';
import { Walkthrough } from './pages/Walkthrough.tsx';

// staff area is a separate chunk: guests on mobile data never download it
const StaffApp = lazy(() => import('./pages/staff/StaffApp.tsx'));

export function App() {
  return (
    <I18nProvider>
      <ToastProvider>
        <BrowserRouter>
          <Suspense fallback={<div className="surface-ox" style={{ minHeight: '100vh' }} />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              <Route path="/t/:token" element={<GuestTable />} />
              <Route path="/login" element={<Login />} />
              <Route path="/walkthrough" element={<Walkthrough />} />
              <Route path="/app/*" element={<StaffApp />} />
              <Route path="/app" element={<Navigate to="/app/floor" replace />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </ToastProvider>
    </I18nProvider>
  );
}

function NotFound() {
  const { t } = useI18n();
  return (
    <main className="surface-ox" style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', textAlign: 'center', padding: 24 }}>
      <div>
        <h1 className="display display--rose" style={{ fontSize: 'clamp(48px, 10vw, 120px)' }}>404</h1>
        <p className="serif" style={{ fontSize: 24 }}>{t('notFoundTitle')}</p>
        <Link className="btn btn--ghost-light" to="/">{t('backHome')}</Link>
      </div>
    </main>
  );
}
