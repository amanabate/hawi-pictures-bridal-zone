import { Outlet } from 'react-router';
import { LanguageProvider } from '@/lib/language-context';
import { AdminAuthProvider } from '@/lib/admin-auth-context';
import OfflineBanner from '@/components/pwa/OfflineBanner';
import PWAInstallPrompt from '@/components/pwa/PWAInstallPrompt';
import PWAUpdateToast from '@/components/pwa/PWAUpdateToast';
import StandaloneHeader from '@/components/pwa/StandaloneHeader';
import { useScrollOnNavigate } from './useScrollRestoration';

export default function PublicLayout() {
  useScrollOnNavigate();

  return (
    <LanguageProvider>
      <AdminAuthProvider>
        <StandaloneHeader />
        <Outlet />
        {/* PWA Enhancements: Offline banner, auto install prompt, update notification */}
        <OfflineBanner />
        <PWAInstallPrompt />
        <PWAUpdateToast />
      </AdminAuthProvider>
    </LanguageProvider>
  );
}
