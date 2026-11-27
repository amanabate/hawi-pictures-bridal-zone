import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { LanguageProvider } from '@/lib/language-context';
import { AdminAuthProvider } from '@/lib/admin-auth-context';
import { usePageMeta } from '@/hooks/use-page-meta';
import { useScrollOnNavigate } from './useScrollRestoration';

export default function AdminLayout() {
  useScrollOnNavigate();
  usePageMeta(
    'Admin Dashboard | Hawi Pictures & Bridal Zone Ethiopia',
    'Studio administration dashboard to review, confirm, and manage wedding bookings and receipts.'
  );

  // The admin area always uses the dark brand colour for the browser chrome.
  useEffect(() => {
    document.documentElement.lang = 'en';
    const metas = Array.from(document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]'));
    const previous = metas.map((m) => m.content);
    metas.forEach((m) => (m.content = '#0B0803'));
    return () => metas.forEach((m, i) => (m.content = previous[i]));
  }, []);

  return (
    <LanguageProvider>
      <AdminAuthProvider>
        <Outlet />
      </AdminAuthProvider>
    </LanguageProvider>
  );
}
