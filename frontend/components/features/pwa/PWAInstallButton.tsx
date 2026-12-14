import React, { useState, useEffect } from 'react';
import { Download, X, Share2, PlusSquare, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { usePWA } from '@/lib/use-pwa';
import { useLanguage } from '@/lib/language-context';

interface PWAInstallButtonProps {
  variant?: 'footer' | 'navbar' | 'compact';
  className?: string;
}

type InstallStatus = 'idle' | 'downloading' | 'installing' | 'success' | 'failed' | 'cancelled';

export default function PWAInstallButton({ variant = 'footer', className = '' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, installApp } = usePWA();
  const { language } = useLanguage();
  const [showIOSModal, setShowIOSModal] = useState(false);
  const [installStatus, setInstallStatus] = useState<InstallStatus>('idle');
  const [progress, setProgress] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);

  // Requirement: Hide footer install button when app is already installed (display-mode: standalone)
  if (isInstalled) {
    return null;
  }

  const buttonLabels = {
    en: 'Install Hawi App',
    om: 'App Hawi Fe\'adhaa',
    am: 'የሃዊ መተግበሪያን ጫን'
  };

  const statusLabels = {
    downloading: {
      en: 'Downloading...',
      om: 'Buufaa jira...',
      am: 'በማውረድ ላይ...'
    },
    installing: {
      en: 'Installing...',
      om: 'Fe\'aa jira...',
      am: 'በመጫን ላይ...'
    },
    success: {
      en: 'App Installed Successfully',
      om: 'App Milkaa\'inaan Fe\'ame',
      am: 'መተግበሪያ በተሳካ ሁኔታ ተጭኗል'
    },
    failed: {
      en: 'Installation Failed',
      om: 'Fe\'iinsi Hin Milkoofne',
      am: 'መጫን አልተሳካም'
    },
    cancelled: {
      en: 'Installation Cancelled',
      om: 'Fe\'iinsa Haqame',
      am: 'መጫን ተሰርዟል'
    }
  };

  // Reset status after success/failure
  useEffect(() => {
    if (installStatus === 'success' || installStatus === 'failed' || installStatus === 'cancelled') {
      const timer = setTimeout(() => {
        setInstallStatus('idle');
        setProgress(0);
        setIsProcessing(false);
      }, 3000);
      return () => clearTimeout(timer);
    }
  }, [installStatus]);

  const handleInstallClick = async () => {
    // Prevent multiple simultaneous installations
    if (isProcessing) return;

    if (isInstallable) {
      setIsProcessing(true);
      setInstallStatus('downloading');
      setProgress(0);

      // Simulate download progress (since browser doesn't provide real progress)
      const downloadInterval = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 90) {
            clearInterval(downloadInterval);
            return 90;
          }
          return prev + 10;
        });
      }, 100);

      try {
        // Transition to installing after download simulation
        setTimeout(() => {
          clearInterval(downloadInterval);
          setInstallStatus('installing');
          setProgress(95);
        }, 1000);

        // Trigger the actual install prompt
        const installed = await installApp();

        clearInterval(downloadInterval);

        if (installed) {
          setProgress(100);
          setInstallStatus('success');
        } else {
          // User dismissed the prompt
          setInstallStatus('cancelled');
        }
      } catch (err) {
        clearInterval(downloadInterval);
        setInstallStatus('failed');
        console.error('[PWA Install]', err);
      }
    } else {
      // iOS or other devices without beforeinstallprompt
      setShowIOSModal(true);
    }
  };

  // Get button content based on status
  const getButtonContent = () => {
    const baseIconClass = variant === 'navbar' 
      ? 'w-3 h-3 md:w-3.5 md:h-3.5 shrink-0' 
      : variant === 'compact' 
      ? 'w-4 h-4 shrink-0' 
      : 'w-3.5 h-3.5 shrink-0';

    const baseTextClass = variant === 'navbar' ? '' : '';

    switch (installStatus) {
      case 'downloading':
        return (
          <>
            <div className="relative">
              <Loader2 className={`${baseIconClass} animate-spin text-[var(--gold)]`} />
              {progress > 0 && (
                <svg className="absolute inset-0" viewBox="0 0 24 24">
                  <circle
                    cx="12"
                    cy="12"
                    r="10"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeDasharray={`${progress * 0.628} 62.8`}
                    strokeLinecap="round"
                    className="text-[var(--gold)] transition-all duration-300"
                    transform="rotate(-90 12 12)"
                  />
                </svg>
              )}
            </div>
            <span className={baseTextClass}>
              {statusLabels.downloading[language] || statusLabels.downloading.en}
              {progress > 0 && progress < 90 && ` ${Math.round(progress)}%`}
            </span>
          </>
        );

      case 'installing':
        return (
          <>
            <div className="relative">
              <Loader2 className={`${baseIconClass} animate-spin text-[var(--gold)]`} />
              <svg className="absolute inset-0" viewBox="0 0 24 24">
                <circle
                  cx="12"
                  cy="12"
                  r="10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeDasharray="56.5 62.8"
                  strokeLinecap="round"
                  className="text-[var(--gold)] transition-all duration-300"
                  transform="rotate(-90 12 12)"
                />
              </svg>
            </div>
            <span className={baseTextClass}>
              {statusLabels.installing[language] || statusLabels.installing.en}
            </span>
          </>
        );

      case 'success':
        return (
          <>
            <CheckCircle2 className={`${baseIconClass} text-emerald-500 animate-in zoom-in duration-300`} />
            <span className={baseTextClass}>
              {statusLabels.success[language] || statusLabels.success.en}
            </span>
          </>
        );

      case 'failed':
        return (
          <>
            <XCircle className={`${baseIconClass} text-red-500 animate-in zoom-in duration-300`} />
            <span className={baseTextClass}>
              {statusLabels.failed[language] || statusLabels.failed.en}
            </span>
          </>
        );

      case 'cancelled':
        return (
          <>
            <XCircle className={`${baseIconClass} text-orange-500 animate-in zoom-in duration-300`} />
            <span className={baseTextClass}>
              {statusLabels.cancelled[language] || statusLabels.cancelled.en}
            </span>
          </>
        );

      default:
        return (
          <>
            <Download className={
              variant === 'navbar' 
                ? 'w-3 h-3 md:w-3.5 md:h-3.5 shrink-0 text-[#141008] md:text-[var(--gold)]' 
                : baseIconClass
            } />
            <span className={baseTextClass}>
              {variant === 'navbar' ? 'Install App' : variant === 'compact' ? 'Install App' : (buttonLabels[language] || buttonLabels.en)}
            </span>
          </>
        );
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        disabled={isProcessing}
        className={
          className ||
          (variant === 'footer'
            ? `px-4 py-2 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] hover:brightness-105 transition-all flex items-center gap-2 shadow-sm ${isProcessing ? 'opacity-90 cursor-not-allowed' : ''}`
            : variant === 'navbar'
            ? `inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[var(--text)] bg-[var(--card-subtle)] hover:bg-[var(--border)] border border-[var(--border)] rounded-full transition-colors whitespace-nowrap ${isProcessing ? 'opacity-90 cursor-not-allowed' : ''}`
            : `w-full px-4 py-3 rounded-xl text-base font-bold text-black bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] hover:brightness-105 transition-all flex items-center justify-center gap-2 shadow-sm ${isProcessing ? 'opacity-90 cursor-not-allowed' : ''}`)
        }
        title="Install Hawi Progressive Web App"
      >
        {getButtonContent()}
      </button>

      {/* iOS Safari / Manual Installation Modal */}
      {showIOSModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in"
          onClick={() => setShowIOSModal(false)}
        >
          <div
            className="bg-[var(--surface)] text-[var(--text)] border-2 border-[var(--gold)]/40 rounded-3xl p-6 sm:p-7 max-w-sm w-full space-y-5 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-full bg-[var(--gold)]/10 text-[var(--gold)] flex items-center justify-center border border-[var(--gold)]/30">
                  <Download className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-bold">
                    {language === 'om' ? 'Bilbila Keessan Irratti Fe\'adhaa' : language === 'am' ? 'በስልክዎ ላይ ይጫኑ' : 'Install Hawi on Your Device'}
                  </h3>
                  <p className="text-[11px] text-[var(--gold-text)] font-semibold">
                    {language === 'om' ? 'Qajeelfama Fe\'iinsaa' : language === 'am' ? 'የመጫኛ መመሪያ' : 'Add to Home Screen'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className="p-1 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Steps Guide */}
            <div className="space-y-3 text-xs bg-[var(--card-subtle)] p-4 rounded-2xl border border-[var(--border)]">
              <div className="flex items-start gap-2.5">
                <div className="w-5 h-5 rounded-full bg-[var(--gold)] text-black font-bold flex items-center justify-center shrink-0 mt-0.5 text-[10px]">
                  1
                </div>
                <div className="leading-snug">
                  {language === 'om' ? (
                    <>Sarara Safari keessaa, mallattoo <strong className="text-[var(--gold-text)]">Share</strong> <Share2 className="w-3 h-3 inline-block text-sky-500 mx-0.5" /> tuqaa.</>
                  ) : language === 'am' ? (
                    <>በሳፋሪ መክፈቻ ላይ፣ <strong className="text-[var(--gold-text)]">የማጋሪያ ምልክቱን (Share)</strong> <Share2 className="w-3 h-3 inline-block text-sky-500 mx-0.5" /> ይጫኑ።</>
                  ) : (
                    <>In Safari or Chrome menu, tap the <strong className="text-[var(--gold-text)]">Share button</strong> <Share2 className="w-3 h-3 inline-block text-sky-500 mx-0.5" />.</>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="w-5 h-5 rounded-full bg-[var(--gold)] text-black font-bold flex items-center justify-center shrink-0 mt-0.5 text-[10px]">
                  2
                </div>
                <div className="leading-snug">
                  {language === 'om' ? (
                    <>Gadi siqsaatii filannoo <strong className="text-[var(--gold-text)]">Add to Home Screen</strong> <PlusSquare className="w-3 h-3 inline-block text-emerald-500 mx-0.5" /> filadhaa.</>
                  ) : language === 'am' ? (
                    <>ወደ ታች ዝቅ ብለው <strong className="text-[var(--gold-text)]">Add to Home Screen</strong> <PlusSquare className="w-3 h-3 inline-block text-emerald-500 mx-0.5" /> የሚለውን ይምረጡ።</>
                  ) : (
                    <>Scroll down and select <strong className="text-[var(--gold-text)]">Add to Home Screen</strong> <PlusSquare className="w-3 h-3 inline-block text-emerald-500 mx-0.5" />.</>
                  )}
                </div>
              </div>

              <div className="flex items-start gap-2.5">
                <div className="w-5 h-5 rounded-full bg-[var(--gold)] text-black font-bold flex items-center justify-center shrink-0 mt-0.5 text-[10px]">
                  3
                </div>
                <div className="leading-snug">
                  {language === 'om' ? (
                    <>Mirga gubbaatti <strong className="text-[var(--text)]">Add</strong> tuqaa. Hawi amma fe&apos;ameera!</>
                  ) : language === 'am' ? (
                    <>በላይኛው ቀኝ ጥግ ላይ <strong className="text-[var(--text)]">Add</strong> የሚለውን ይጫኑ። መተግበሪያው ተጭኗል!</>
                  ) : (
                    <>Tap <strong className="text-[var(--text)]">Add</strong> in the top right corner. Hawi is now installed!</>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowIOSModal(false)}
              className="w-full py-2.5 rounded-xl bg-[var(--gold)] text-black font-bold text-xs hover:opacity-90 transition-opacity"
            >
              {language === 'om' ? 'Hubadheera' : language === 'am' ? 'ተረድቻለሁ' : 'Got it'}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
