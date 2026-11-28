import React, { useState, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { Link } from 'react-router';
import {
  Calendar,
  Clock,
  User,
  Upload,
  CheckCircle2,
  AlertCircle,
  CreditCard,
  Copy,
  Check,
  Send,
  Info,
  UserCheck,
  Phone,
  WifiOff,
  Search,
  Landmark,
  Smartphone
} from 'lucide-react';
import {
  PACKAGES_DATA,
  getPackageName,
  getPackageTagline,
  getPackageFeatures
} from '@/data/packages';
import { Booking, periodFromLabel } from '@/lib/storage';
import { ETHIOPIA_COUNTRY_CODE, isValidLocalMobile, toInternationalMobile, toLocalMobileDigits } from '@/lib/phone';
import { useManagedPackages, toPublicWeddingPackage } from '@/lib/data-store';
import { validateTelegramUsername } from '@/lib/client-messages';
import { useLanguage } from '@/lib/language-context';
import { usePWA } from '@/lib/use-pwa';
import { useServerDate } from '@/hooks/use-server-date';
import { useAdminSettings } from '@/hooks/use-admin-settings';
import { useContactPhones, usePaymentMethods } from '@/lib/studio-contact';

export default function BookingForm() {
  const contactPhones = useContactPhones();
  const paymentMethods = usePaymentMethods();
  const { t, language, formatCurrency } = useLanguage();
  const [searchParams] = useSearchParams();
  const preSelectedPackageId = searchParams.get('package');

  const managedPackages = useManagedPackages();
  const { today: serverDate, loading: dateLoading } = useServerDate();
  const { settings: adminSettings, loading: settingsLoading } = useAdminSettings();

  const activePackages = useMemo(() => {
    const list = managedPackages.filter((p) => p.status === 'active' && !p.deletedAt);
    return list.map(toPublicWeddingPackage);
  }, [managedPackages]);

  // Form State (initialized cleanly to ensure 100% identical SSR & client hydration)
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState(''); // 9 digits after +251, starting with 9
  const [telegramUsername, setTelegramUsername] = useState('');
  const [isPhoneOnly, setIsPhoneOnly] = useState(false);
  // Notifications to the client use the language they are browsing the site in.
  const clientLanguage = (language as 'en' | 'om' | 'am') || 'en';

  const [selectedPackageId, setSelectedPackageId] = useState(
    preSelectedPackageId || (activePackages[0]?.id || 'special-package')
  );

  // Initial event date (set to server date after loading)
  const [eventDate, setEventDate] = useState('');
  
  // Update event date when server date loads
  React.useEffect(() => {
    if (serverDate && !eventDate) {
      setEventDate(serverDate);
    }
  }, [serverDate, eventDate]);
  const [timeOfDay, setTimeOfDay] = useState('Full Day (All Day & Evening)');
  const [notes, setNotes] = useState('');
  // Provider code of the chosen deposit account (e.g. 'cbe'); falls back to the first listed account.
  const [paymentMethod, setPaymentMethod] = useState('');
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const { isOnline } = usePWA();


  // Confirmation modal state
  const [confirmedBooking, setConfirmedBooking] = useState<Booking | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedAccountIndex, setCopiedAccountIndex] = useState<number | null>(null);
  const selectedPayment = paymentMethods.find((m) => m.provider === paymentMethod) ?? paymentMethods[0];
  const [hasLoadedDraft, setHasLoadedDraft] = useState(false);

  // Restore saved offline draft on client mount only after initial hydration completes
  React.useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem('hawi_booking_draft_v1');
        if (saved) {
          const draft = JSON.parse(saved);
          if (draft.fullName) setFullName(draft.fullName);
          if (draft.phone) setPhone(toLocalMobileDigits(draft.phone));
          if (draft.telegramUsername) setTelegramUsername(draft.telegramUsername);
          if (typeof draft.isPhoneOnly === 'boolean') setIsPhoneOnly(draft.isPhoneOnly);
          if (draft.eventDate) setEventDate(draft.eventDate);
          if (draft.timeOfDay) setTimeOfDay(draft.timeOfDay);
          if (draft.notes) setNotes(draft.notes);
          if (draft.paymentMethod) setPaymentMethod(draft.paymentMethod);
        }
      } catch {
        // ignore
      } finally {
        setHasLoadedDraft(true);
      }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Keep what the user typed saved locally so offline disconnect never loses work
  React.useEffect(() => {
    if (!hasLoadedDraft) return;
    try {
      const draft = {
        fullName,
        phone,
        telegramUsername,
        isPhoneOnly,
        notes,
        eventDate,
        timeOfDay,
        paymentMethod
      };
      localStorage.setItem('hawi_booking_draft_v1', JSON.stringify(draft));
    } catch {
      // ignore
    }
  }, [hasLoadedDraft, fullName, phone, telegramUsername, isPhoneOnly, notes, eventDate, timeOfDay, paymentMethod]);

  // Synchronize package selection if URL parameter updates
  const [prevParam, setPrevParam] = useState(preSelectedPackageId);
  if (preSelectedPackageId !== prevParam) {
    setPrevParam(preSelectedPackageId);
    if (preSelectedPackageId) {
      setSelectedPackageId(preSelectedPackageId);
    }
  }

  const currentPackage =
    activePackages.find((p) => p.id === selectedPackageId) ||
    activePackages[0] ||
    PACKAGES_DATA[0];

  // Handle image upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 1 * 1024 * 1024) {
        setErrorMsg(t('booking.errors.fileTooLarge'));
        return;
      }
      setScreenshotFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setScreenshotPreview(reader.result as string);
        setErrorMsg('');
      };
      reader.readAsDataURL(file);
    }
  };

  // Submit Handler
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!fullName.trim()) {
      setErrorMsg(t('booking.errors.enterName'));
      return;
    }
    if (!phone.trim()) {
      setErrorMsg(t('booking.errors.enterPhone'));
      return;
    }
    if (!isValidLocalMobile(phone)) {
      setErrorMsg(t('booking.errors.validPhone'));
      return;
    }

    // Validate Telegram username if not marked phone-only
    let cleanTelegram: string | null = null;
    if (!isPhoneOnly) {
      const tgValidation = validateTelegramUsername(telegramUsername);
      if (!tgValidation.isValid) {
        setErrorMsg(tgValidation.error || t('booking.errors.validTelegram'));
        return;
      }
      cleanTelegram = tgValidation.clean;
    }

    if (!eventDate) {
      setErrorMsg(t('booking.errors.selectDate'));
      return;
    }

    setIsSubmitting(true);

    try {
      // Determine period
      const period = periodFromLabel(timeOfDay);

      const formData = new FormData();
      formData.append('customerName', fullName.trim());
      formData.append('phone', toInternationalMobile(phone));
      if (cleanTelegram) formData.append('telegramUsername', cleanTelegram);
      formData.append('phoneOnly', String(isPhoneOnly));
      formData.append('packageId', currentPackage.id);
      formData.append('eventDate', eventDate);
      formData.append('period', period);
      formData.append('timeOfDay', timeOfDay);
      formData.append('venue', '');
      formData.append('city', 'Addis Ababa');
      formData.append('notes', notes.trim());
      formData.append('language', clientLanguage);
      formData.append('paymentMethod', selectedPayment.provider);
      formData.append('paymentMethodLabel', selectedPayment.name);
      formData.append('referenceNumber', referenceNumber.trim() || `TXN-${Date.now().toString().slice(-6)}`);

      if (screenshotFile) {
        formData.append('screenshot', screenshotFile);
      }

      const res = await fetch('/api/public/bookings', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: formData
      });

      const resJson = await res.json().catch(() => null);

      if (!res.ok || !resJson?.success) {
        const errObj = resJson?.error;
        const displayError = errObj?.message || t('booking.errors.saveFailed');
        setErrorMsg(displayError);
        setIsSubmitting(false);
        return;
      }

      const serverBooking = resJson.data;
      const localizedPkgName = getPackageName(currentPackage, language);

      const newBooking: Booking = {
        id: serverBooking.booking_code,
        bookingCode: serverBooking.booking_code,
        fullName: serverBooking.customer_name,
        phone: toInternationalMobile(phone),
        telegramUsername: cleanTelegram,
        isPhoneOnly: isPhoneOnly,
        clientLanguage,
        packageId: currentPackage.id,
        packageName: localizedPkgName,
        packagePrice: formatCurrency(currentPackage.price),
        priceNumeric: currentPackage.price,
        depositRequired: currentPackage.depositAmount,
        eventDate: serverBooking.event_date,
        timeOfDay,
        venue: '',
        notes: notes.trim(),
        paymentScreenshot: screenshotPreview || undefined,
        paymentMethod: selectedPayment.name,
        status: 'Pending',
        notificationStatus: {
          notified: false
        },
        createdAt: new Date().toISOString()
      };

      try {
        localStorage.removeItem('hawi_booking_draft_v1');
      } catch {
        // ignore
      }

      setConfirmedBooking(newBooking);
      setIsSubmitting(false);
    } catch (err) {
      console.error('[Booking Submit Exception]', err);
      setErrorMsg(t('booking.errors.saveFailed'));
      setIsSubmitting(false);
    }
  };

  const copyBookingCode = () => {
    if (confirmedBooking) {
      navigator.clipboard.writeText(confirmedBooking.bookingCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
    }
  };

  return (
    <div className="py-12 sm:py-20 bg-[var(--bg)] text-[var(--text)] transition-colors duration-200">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <div className="flex items-center justify-center gap-2 text-xs font-bold uppercase tracking-widest text-[var(--gold)]">
            <span>{t('booking.headerBadge')}</span>
          </div>
          <h1 className="font-serif text-3xl sm:text-4xl lg:text-5xl font-bold text-[var(--text)] tracking-tight">
            {t('booking.headerTitle')}
          </h1>
          <p className="text-sm sm:text-base text-[var(--text-muted)] leading-relaxed">
            {t('booking.headerSubtitle')}
          </p>
          <div className="pt-2">
            <Link
              to="/booking/check"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[var(--card-subtle)] border border-[var(--border)] text-xs font-semibold text-[var(--gold)] hover:border-[var(--gold)] hover:bg-[var(--surface)] transition-all"
            >
              <Search className="w-3.5 h-3.5" />
              <span>{t('booking.checkBookingLink')}</span>
            </Link>
          </div>
        </div>

        {/* Main Grid: Form + Package Summary */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Form (8 Cols) */}
          <div className="lg:col-span-8 bg-[var(--surface)] text-[var(--text)] rounded-3xl p-6 sm:p-10 border border-[var(--border)] shadow-sm">
            {errorMsg && (
              <div className="mb-6 p-4 rounded-xl bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400 text-xs sm:text-sm flex items-start gap-2.5">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              {/* Deposit payment accounts (first in the form) */}
              <div className="space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gold)] border-b border-[var(--border)] pb-2">
                  <CreditCard className="w-4 h-4 text-[var(--gold)]" />
                  <span>{t('booking.paymentSectionTitle')}</span>
                </div>

                {/* Payment account tabs: pick a logo, its account details show below */}
                <div role="tablist" aria-label={t('booking.acceptedAccountsTitle')} className="grid gap-1.5 sm:gap-2"
                  style={{ gridTemplateColumns: `repeat(${paymentMethods.length <= 4 ? paymentMethods.length : 3}, minmax(0, 1fr))` }}
                >
                  {paymentMethods.map((method, idx) => {
                    const selected = selectedPayment.provider === method.provider;
                    return (
                      <button
                        key={method.provider}
                        type="button"
                        role="tab"
                        id={`payment-tab-${idx}`}
                        aria-selected={selected}
                        aria-controls="payment-account-panel"
                        title={method.name}
                        onClick={() => {
                          setPaymentMethod(method.provider);
                          setCopiedAccountIndex(null);
                        }}
                        className={`min-w-0 flex flex-col items-center gap-1 sm:gap-1.5 px-0.5 py-2 sm:p-3 rounded-xl border transition-all ${
                          selected
                            ? 'border-[var(--gold)] bg-[var(--card-subtle)] ring-2 ring-[var(--gold)]/30'
                            : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--gold)]/50'
                        }`}
                      >
                        {method.logo ? (
                          <img
                            src={method.logo}
                            alt=""
                            aria-hidden="true"
                            className="w-8 h-8 sm:w-11 sm:h-11 rounded-full bg-white border border-[var(--border)] p-1 object-contain"
                          />
                        ) : (
                          <span
                            className="w-8 h-8 sm:w-11 sm:h-11 rounded-full flex items-center justify-center"
                            style={{ backgroundColor: `${method.accent}1F`, color: method.accent }}
                            aria-hidden="true"
                          >
                            {method.kind === 'mobile' ? <Smartphone className="w-4 h-4 sm:w-5 sm:h-5" /> : <Landmark className="w-4 h-4 sm:w-5 sm:h-5" />}
                          </span>
                        )}
                        <span
                          className={`w-full truncate text-[10px] sm:text-[11px] font-semibold leading-tight tracking-tight sm:tracking-normal text-center ${
                            selected ? 'text-[var(--gold)]' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {method.shortName}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {(() => {
                  const idx = Math.max(0, paymentMethods.findIndex((m) => m.provider === selectedPayment.provider));
                  const method = selectedPayment;
                  const copied = copiedAccountIndex === idx;
                  return (
                    <div
                      id="payment-account-panel"
                      role="tabpanel"
                      aria-labelledby={`payment-tab-${idx}`}
                      className="p-4 sm:p-5 rounded-2xl border border-[var(--gold)]/40 bg-[var(--card-subtle)] space-y-3"
                    >
                      <div className="text-sm font-bold text-[var(--text)]">{method.name}</div>
                      <div className="flex items-end justify-between gap-3 flex-wrap">
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
                            {t('booking.accountNumberLabel')}
                          </div>
                          <div className="font-mono text-lg sm:text-xl font-bold text-[var(--gold)] tracking-wider break-all">
                            {method.accountNumber}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard.writeText(method.accountNumber);
                            setCopiedAccountIndex(idx);
                            setTimeout(() => setCopiedAccountIndex(null), 2000);
                          }}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                            copied
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600'
                              : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--gold)]/60'
                          }`}
                        >
                          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? t('common.copied') : t('common.copy')}
                        </button>
                      </div>
                      <div className="pt-2 border-t border-[var(--border)]">
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">
                          {t('booking.accountHolderLabel')}
                        </div>
                        <div className="text-sm font-semibold text-[var(--text)]">{method.accountName}</div>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Step 1: Client Info & Telegram */}
              <div className="space-y-4">
                <div className="flex items-center border-b border-[var(--border)] pb-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gold)]">
                    <User className="w-4 h-4 text-[var(--gold)]" />
                    <span>{t('booking.coupleSectionTitle')}</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">
                      {t('booking.fullNameLabel')} <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      placeholder={t('booking.fullNamePlaceholder')}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">
                      {t('booking.phoneLabel')} <span className="text-red-500">*</span>
                    </label>
                    <div
                      className={`flex items-stretch rounded-xl bg-[var(--input-bg)] border text-xs sm:text-sm font-mono focus-within:ring-2 focus-within:ring-[var(--gold)] transition-all ${
                        phone && !isValidLocalMobile(phone) ? 'border-red-400' : 'border-[var(--border)]'
                      }`}
                    >
                      <span className="flex items-center pl-4 pr-2 text-[var(--text-muted)] border-r border-[var(--border)] select-none">
                        {ETHIOPIA_COUNTRY_CODE}
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        autoComplete="tel-national"
                        required
                        pattern="0?9[0-9]{8}"
                        title={t('booking.errors.validPhone')}
                        placeholder={t('booking.phonePlaceholder')}
                        value={phone}
                        onChange={(e) => setPhone(toLocalMobileDigits(e.target.value))}
                        onPaste={(e) => {
                          e.preventDefault();
                          setPhone(toLocalMobileDigits(e.clipboardData.getData('text')));
                        }}
                        className="w-full min-w-0 px-3 py-2.5 bg-transparent rounded-r-xl text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none"
                      />
                    </div>
                    {phone && !isValidLocalMobile(phone) && (
                      <p className="text-[11px] text-red-500">{t('booking.errors.validPhone')}</p>
                    )}
                  </div>
                </div>

                {/* Telegram Username Section */}
                <div className="p-4 rounded-2xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-sky-500" />
                      <span>{t('booking.telegramLabel')}</span>
                      {!isPhoneOnly && <span className="text-red-500">*</span>}
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-[var(--text-muted)] hover:text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={isPhoneOnly}
                        onChange={(e) => setIsPhoneOnly(e.target.checked)}
                        className="rounded border-[var(--border)] text-[var(--gold)] focus:ring-[var(--gold)] w-3.5 h-3.5 cursor-pointer"
                      />
                      <span>{t('booking.phoneOnlyCheckbox')}</span>
                    </label>
                  </div>

                  {!isPhoneOnly ? (
                    <div className="space-y-1.5">
                      <div className="relative">
                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-mono text-[var(--text-muted)]">
                          @
                        </span>
                        <input
                          type="text"
                          required={!isPhoneOnly}
                          placeholder={t('booking.telegramPlaceholder')}
                          value={telegramUsername}
                          onChange={(e) => setTelegramUsername(e.target.value)}
                          className="w-full pl-8 pr-4 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all font-mono"
                        />
                      </div>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {t('booking.telegramHint')}
                      </p>
                    </div>
                  ) : (
                    <div className="text-xs text-[var(--text-muted)] flex items-center gap-2 bg-[var(--surface)] p-2.5 rounded-xl border border-[var(--border)]">
                      <Info className="w-4 h-4 text-[var(--gold)] shrink-0" />
                      <span>You have opted for phone communication. Our studio managers will contact you via direct phone call.</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Step 2: Package Selection */}
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gold)]">
                    <span>{t('booking.packageSectionTitle')}</span>
                  </div>
                  <Link
                    to="/packages"
                    className="text-xs text-[var(--gold)] hover:underline font-bold"
                  >
                    Compare all packages →
                  </Link>
                </div>

                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--text)]">
                    {t('booking.selectPackageLabel')} <span className="text-red-500">*</span>
                  </label>
                  <select
                    value={selectedPackageId}
                    onChange={(e) => setSelectedPackageId(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] font-medium focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all cursor-pointer"
                  >
                    {activePackages.map((pkg) => {
                      const name = getPackageName(pkg, language);
                      const price = formatCurrency(pkg.price);
                      return (
                        <option key={pkg.id} value={pkg.id} className="bg-[var(--surface)] text-[var(--text)]">
                          {pkg.isSpecial ? '⭐ SPECIAL: ' : ''}
                          {name} — {price} ({pkg.categoryLabel})
                        </option>
                      );
                    })}
                  </select>
                </div>
              </div>

              {/* Step 3: Event Date & Period Selection */}
              <div className="space-y-4 pt-2">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[var(--gold)]">
                    <Calendar className="w-4 h-4 text-[var(--gold)]" />
                    <span>{t('booking.dateSectionTitle')}</span>
                  </div>
                </div>

                {/* Primary Date Input */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">
                      {t('booking.selectDateLabel')} <span className="text-red-500">*</span>
                    </label>

                    <input
                      type="date"
                      required
                      value={eventDate}
                      min={serverDate || undefined}
                      onChange={(e) => setEventDate(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all font-mono [color-scheme:light] dark:[color-scheme:dark]"
                    />
                    {adminSettings && adminSettings.minimumDaysAhead > 0 && (
                      <p className="text-[10px] text-[var(--text-muted)]">
                        Bookings require at least {adminSettings.minimumDaysAhead} day{adminSettings.minimumDaysAhead > 1 ? 's' : ''} advance notice
                      </p>
                    )}
                  </div>

                  {/* Period Selector */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[var(--text)]">
                      {t('booking.timeSectionTitle')} <span className="text-red-500">*</span>
                    </label>
                    <select
                      value={timeOfDay}
                      onChange={(e) => setTimeOfDay(e.target.value)}
                      className="w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all cursor-pointer"
                    >
                      <option
                        value="Full Day (All Day & Evening)"
                        className="bg-[var(--surface)] text-[var(--text)]"
                      >
                        {t('booking.fullDayLabel')} ({t('booking.fullDayDesc')})
                      </option>
                      <option
                        value="Morning (8:00 AM - 12:00 PM)"
                        className="bg-[var(--surface)] text-[var(--text)]"
                      >
                        {t('booking.morningLabel')}
                      </option>
                      <option
                        value="Afternoon (1:00 PM - 5:00 PM)"
                        className="bg-[var(--surface)] text-[var(--text)]"
                      >
                        {t('booking.afternoonLabel')}
                      </option>
                      <option
                        value="Evening Reception (5:00 PM - 11:00 PM)"
                        className="bg-[var(--surface)] text-[var(--text)]"
                      >
                        {t('booking.eveningLabel')}
                      </option>
                    </select>
                  </div>
                </div>

                {/* Notes */}
                <div className="space-y-1.5 pt-1">
                  <label className="text-xs font-semibold text-[var(--text)]">
                    {t('booking.notesLabel')}
                  </label>
                  <textarea
                    rows={3}
                    placeholder={t('booking.notesPlaceholder')}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    className="w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs sm:text-sm text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all resize-y"
                  />
                </div>
              </div>

              {/* Payment receipt upload */}
              <div className="space-y-4 pt-2">
                {/* File Upload Box */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-[var(--text)]">
                    {t('booking.uploadLabel')} <span className="text-[var(--text-muted)] font-normal">{t('booking.uploadHint')}</span>
                  </label>

                  {screenshotPreview ? (
                    <div className="relative rounded-2xl overflow-hidden border border-[var(--gold)] bg-[var(--card-subtle)] p-3 flex items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 rounded-lg bg-[var(--surface)] overflow-hidden border border-[var(--border)] shrink-0">
                          <img
                            src={screenshotPreview}
                            alt="Receipt preview"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div>
                          <div className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                            <span>Receipt attached successfully</span>
                          </div>
                          <div className="text-[11px] text-[var(--text-muted)]">{t('booking.changeImage')}</div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setScreenshotPreview(null)}
                        className="text-xs text-red-500 hover:underline px-2 py-1"
                      >
                        Remove
                      </button>
                    </div>
                  ) : (
                    <label className="border-2 border-dashed border-[var(--border)] hover:border-[var(--gold)]/60 rounded-2xl p-6 text-center cursor-pointer block bg-[var(--input-bg)] transition-colors">
                      <input
                        type="file"
                        accept="image/*,image/png,image/jpeg,image/webp"
                        onChange={handleFileUpload}
                        className="hidden"
                      />
                      <Upload className="w-8 h-8 mx-auto text-[var(--gold)] mb-2" />
                      <div className="text-xs font-semibold text-[var(--text)]">
                        {t('booking.uploadButton')}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)] mt-1">
                        Camera or Gallery (PNG, JPG, or WEBP up to 1MB)
                      </div>
                    </label>
                  )}
                </div>
              </div>

              {/* Submit Button */}
              <div className="pt-4 space-y-2">
                {!isOnline && (
                  <div className="flex items-center gap-2 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-200 text-xs">
                    <WifiOff className="w-4 h-4 shrink-0 text-amber-500" />
                    <span>{t('booking.offlineSubmitMessage')}</span>
                  </div>
                )}
                <button
                  type="submit"
                  disabled={!isOnline || isSubmitting}
                  className={`w-full py-4 rounded-2xl font-bold text-sm tracking-wide transition-all duration-200 flex items-center justify-center gap-2 ${
                    !isOnline
                      ? 'bg-zinc-400 dark:bg-zinc-700 text-zinc-200 cursor-not-allowed'
                      : 'bg-gradient-to-r from-[#D4AF37] via-[#F3E5AB] to-[#AA771C] text-black shadow-lg hover:shadow-xl hover:scale-[1.005] active:scale-[0.995]'
                  }`}
                >
                  {!isOnline ? (
                    <span className="flex items-center gap-2 text-xs sm:text-sm">
                      <WifiOff className="w-4 h-4" />
                      {t('booking.offlineSubmitMessage')}
                    </span>
                  ) : isSubmitting ? (
                    <span>{t('booking.submittingButton')}</span>
                  ) : (
                    <span>{t('booking.submitButton')}</span>
                  )}
                </button>
                <p className="text-center text-[11px] text-[var(--text-muted)] mt-2">
                  {t('booking.securityNote')}
                </p>
              </div>
            </form>
          </div>

          {/* Right Summary Card (4 Cols) */}
          <div className="lg:col-span-4 space-y-6">
            {/* Selected Package Details */}
            <div className="bg-[var(--surface)] text-[var(--text)] rounded-3xl p-6 sm:p-8 border border-[var(--border)] shadow-sm space-y-6">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-4">
                <div>
                  <div className="text-[10px] uppercase font-bold tracking-wider text-[var(--gold)]">
                    Reservation Summary
                  </div>
                  <h3 className="font-serif text-xl font-bold text-[var(--text)] mt-0.5">
                    {getPackageName(currentPackage, language)}
                  </h3>
                </div>
                <div className="text-right">
                  <div className="font-serif text-lg font-bold text-[var(--gold)]">
                    {formatCurrency(currentPackage.price)}
                  </div>
                  <div className="text-[10px] text-[var(--text-muted)]">Official Price</div>
                </div>
              </div>

              {/* Package Snapshot */}
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between py-1.5 border-b border-[var(--border)]">
                  <span className="text-[var(--text-muted)]">Coverage Duration:</span>
                  <span className="font-semibold text-[var(--text)]">{currentPackage.daysCoverage}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[var(--border)]">
                  <span className="text-[var(--text-muted)]">Production Crew:</span>
                  <span className="font-semibold text-[var(--text)]">{currentPackage.team}</span>
                </div>
                <div className="flex items-center justify-between py-1.5 border-b border-[var(--border)]">
                  <span className="text-[var(--text-muted)]">Deposit to Lock Date:</span>
                  <span className="font-bold text-[var(--gold)]">{currentPackage.depositAmount || 'Inquire with Studio'}</span>
                </div>
              </div>

              {/* What's included preview */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-[var(--text)] uppercase tracking-wider">
                  {t('booking.packageIncludedItems')}:
                </div>
                <ul className="space-y-1.5 text-xs text-[var(--text-muted)]">
                  {getPackageFeatures(currentPackage, language).slice(0, 5).map((feat, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <Check className="w-3.5 h-3.5 text-[var(--gold)] shrink-0 mt-0.5" />
                      <span>{feat}</span>
                    </li>
                  ))}
                  {currentPackage.features.length > 5 && (
                    <li className="text-[11px] text-[var(--gold)] font-medium pl-5">
                      + {currentPackage.features.length - 5} additional luxury deliverables
                    </li>
                  )}
                </ul>
              </div>

              {/* Call Hotline direct */}
              <div className="pt-4 border-t border-[var(--border)] space-y-2">
                <div className="text-xs font-semibold text-[var(--text)]">Questions before booking?</div>
                <div className="flex flex-col gap-1.5 text-xs">
                  <a
                    href={`tel:${contactPhones[0].raw}`}
                    className="p-2.5 rounded-xl bg-[var(--card-subtle)] hover:bg-[var(--input-bg)] border border-[var(--border)] flex items-center justify-between transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-[var(--gold)]" />
                      <span>{t('contact.mainPhotoLabel')}</span>
                    </span>
                    <span className="font-mono font-bold text-[var(--gold-text)]">{contactPhones[0].display}</span>
                  </a>
                  <a
                    href={`tel:${contactPhones[1].raw}`}
                    className="p-2.5 rounded-xl bg-[var(--card-subtle)] hover:bg-[var(--input-bg)] border border-[var(--border)] flex items-center justify-between transition-colors"
                  >
                    <span className="flex items-center gap-2">
                      <Phone className="w-3.5 h-3.5 text-[var(--gold)]" />
                      <span>{t('contact.bridalSalonLabel')}</span>
                    </span>
                    <span className="font-mono font-bold text-[var(--gold-text)]">{contactPhones[1].display}</span>
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CONFIRMATION MODAL */}
      {confirmedBooking && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
        >
          <div className="bg-[var(--surface)] border border-[var(--gold)]/40 rounded-3xl p-6 sm:p-10 max-w-lg w-full text-center space-y-6 shadow-2xl relative">
            <div className="w-16 h-16 rounded-full bg-[var(--gold)]/10 text-[var(--gold)] mx-auto flex items-center justify-center border border-[var(--gold)]/30">
              <CheckCircle2 className="w-10 h-10" />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-widest text-[var(--gold)]">
                {t('booking.confirmation.badge')}
              </div>
              <h2 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)]">
                {t('booking.confirmation.title')}, {confirmedBooking.fullName}!
              </h2>
              <p className="text-xs sm:text-sm text-[var(--text-muted)] leading-relaxed">
                {t('booking.confirmation.subtitle')}
              </p>
            </div>

            {/* Booking Code Card */}
            <div className="p-4 rounded-2xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
              <div className="text-xs text-[var(--text-muted)] uppercase tracking-wider font-semibold">
                {t('booking.confirmation.codeLabel')}
              </div>
              <div className="flex items-center justify-center gap-2">
                <span className="font-mono text-xl sm:text-2xl font-bold text-[var(--gold)] tracking-wide">
                  {confirmedBooking.bookingCode}
                </span>
                <button
                  type="button"
                  onClick={copyBookingCode}
                  className="p-1.5 rounded-lg bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--gold)] transition-colors text-[var(--text)]"
                  title="Copy Code"
                >
                  {copiedCode ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              {copiedCode && <div className="text-[11px] text-emerald-600 font-semibold">{t('booking.confirmation.copied')}</div>}
            </div>

            {/* Summary Details */}
            <div className="text-left text-xs space-y-2 p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('booking.confirmation.packageLabel')}:</span>
                <span className="font-semibold text-[var(--text)]">{confirmedBooking.packageName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('booking.confirmation.dateLabel')}:</span>
                <span className="font-mono font-semibold text-[var(--text)]">{confirmedBooking.eventDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('booking.confirmation.periodLabel')}:</span>
                <span className="font-semibold text-[var(--text)]">{confirmedBooking.timeOfDay}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('booking.confirmation.telegramLabel')}:</span>
                <span className="font-mono text-[var(--gold-text)]">
                  {confirmedBooking.telegramUsername ? `@${confirmedBooking.telegramUsername}` : t('booking.confirmation.phoneOnlyLabel')}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('booking.confirmation.depositLabel')}:</span>
                <span className="font-bold text-[var(--gold)]">{confirmedBooking.depositRequired}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">{t('booking.confirmation.statusLabel')}:</span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/10 text-amber-600 border border-amber-500/30">
                  {confirmedBooking.status} ({t('booking.confirmation.reviewingReceipt')})
                </span>
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2 pt-2">
              <Link
                to="/admin"
                className="block w-full py-3 rounded-xl bg-gradient-to-r from-[#D4AF37] to-[#AA771C] text-black font-bold text-xs uppercase tracking-wider hover:opacity-90 shadow-md"
              >
                {t('booking.confirmation.viewAdminButton')}
              </Link>
              <button
                type="button"
                onClick={() => setConfirmedBooking(null)}
                className="w-full py-2.5 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--card-subtle)]"
              >
                {t('booking.confirmation.closeButton')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
