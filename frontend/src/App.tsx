import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import PublicLayout from './layouts/PublicLayout';
import AdminLayout from './layouts/AdminLayout';
import HomePage from './pages/HomePage';
import ConnectionIndicator from '@/components/pwa/ConnectionIndicator';

// Pages other than the home page load on demand; the dashboard is only used by staff.
const PackagesPage = lazy(() => import('./pages/PackagesPage'));
const BookingPage = lazy(() => import('./pages/BookingPage'));
const CheckBookingPage = lazy(() => import('./pages/CheckBookingPage'));
const OfflinePage = lazy(() => import('./pages/OfflinePage'));
const JoinPage = lazy(() => import('./pages/JoinPage'));
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'));
const AdminPage = lazy(() => import('./pages/admin/AdminPage'));

function PageLoading() {
  return <div className="min-h-screen bg-[var(--bg)]" />;
}

function AdminLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]">
      <div className="text-center">
        <div className="w-16 h-16 border-4 border-[var(--gold)] border-t-transparent rounded-full animate-spin mx-auto mb-4" />
        <p className="text-[var(--text-muted)]">Loading...</p>
      </div>
    </div>
  );
}

function Lazy({ page }: { page: React.ReactNode }) {
  return <Suspense fallback={<PageLoading />}>{page}</Suspense>;
}

export default function App() {
  return (
    <>
      <ConnectionIndicator />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<HomePage />} />
          <Route path="packages" element={<Lazy page={<PackagesPage />} />} />
          <Route path="booking" element={<Lazy page={<BookingPage />} />} />
          <Route path="booking/check" element={<Lazy page={<CheckBookingPage />} />} />
          <Route path="offline" element={<Lazy page={<OfflinePage />} />} />
          <Route path="join/:token" element={<Lazy page={<JoinPage />} />} />
          <Route path="*" element={<Lazy page={<NotFoundPage />} />} />
        </Route>
        <Route element={<AdminLayout />}>
          <Route
            path="admin"
            element={
              <Suspense fallback={<AdminLoading />}>
                <AdminPage />
              </Suspense>
            }
          />
        </Route>
      </Routes>
    </>
  );
}
