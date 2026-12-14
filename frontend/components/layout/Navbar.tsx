import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router';
import { useLocation } from 'react-router';
import { Phone, Calendar, Menu, X, Heart, ChevronDown, LogIn, LayoutDashboard, Download } from 'lucide-react';
import ThemeToggle from '@/components/ThemeToggle';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import PWAInstallButton from '@/components/pwa/PWAInstallButton';
import { useLanguage } from '@/lib/language-context';
import { useAdminAuth } from '@/lib/admin-auth-context';
import { useContactPhones } from '@/lib/studio-contact';

export default function Navbar() {
  const contactPhones = useContactPhones();
  const { pathname } = useLocation();
  const { t, language } = useLanguage();
  const { isAuthenticated } = useAdminAuth();
  // Studio staff sign in at /admin; once signed in the same button opens the dashboard.
  const adminLabel = isAuthenticated ? t('nav.admin') : t('nav.login');
  const AdminIcon = isAuthenticated ? LayoutDashboard : LogIn;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Desktop nav shows as many links as fit; the rest go under "More".
  // Label widths differ a lot between languages (Afaan Oromoo labels are longest).
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const moreDropdownRef = useRef<HTMLDivElement>(null);
  const [visibleCount, setVisibleCount] = useState<number | null>(null);
  // The menu belongs to the page/language it was opened on, so navigating or switching language closes it.
  const [moreOpenFor, setMoreOpenFor] = useState<string | null>(null);
  const moreKey = `${pathname}|${language}`;
  const showMore = moreOpenFor === moreKey;
  const setShowMore = (open: boolean) => setMoreOpenFor(open ? moreKey : null);
  const [moreDropdownPosition, setMoreDropdownPosition] = useState({ top: 0, right: 0 });

  // Navigation Links with "About" placed between "Gallery" and "Contact"
  const navLinks = [
    { label: t('nav.home'), href: '/' },
    { label: t('nav.services'), href: '/#services' },
    { label: t('nav.gallery'), href: '/#gallery' },
    { label: t('nav.about'), href: '/#about' },
    { label: t('nav.contact'), href: '/#contact' },
    { label: t('nav.packages'), href: '/packages' },
    { label: t('nav.booking'), href: '/booking' },
    { label: t('booking.checkBookingLink') || 'Check Status', href: '/booking/check' },
    // Admin link removed - access via direct URL /admin with login
  ];

  const handleLinkClick = (href: string, e: React.MouseEvent) => {
    if (href.startsWith('/#') && pathname === '/') {
      e.preventDefault();
      const id = href.replace('/#', '');
      const el = document.getElementById(id);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
        window.history.pushState(null, '', href.replace('/', ''));
      }
    }
    setMobileMenuOpen(false);
  };

  useLayoutEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!nav || !measure) return;

    const NAV_GAP = 20; // px between links, matches gap-5 below
    const recalc = () => {
      const available = nav.clientWidth;
      if (available === 0) return; // hidden below md
      const items = Array.from(measure.children) as HTMLElement[];
      const linkWidths = items.slice(0, -1).map((el) => el.offsetWidth);
      const moreWidth = items[items.length - 1].offsetWidth;
      const total = linkWidths.reduce((sum, w) => sum + w, 0) + NAV_GAP * (linkWidths.length - 1);
      if (total <= available) {
        setVisibleCount(linkWidths.length);
        return;
      }
      let used = moreWidth;
      let count = 0;
      while (count < linkWidths.length && used + NAV_GAP + linkWidths[count] <= available) {
        used += NAV_GAP + linkWidths[count];
        count++;
      }
      setVisibleCount(count);
    };

    recalc();
    const observer = new ResizeObserver(recalc);
    observer.observe(nav);
    document.fonts?.ready.then(recalc); // web fonts change label widths once loaded
    return () => observer.disconnect();
  }, [language]);

  // Close the "More" dropdown on outside click or Escape.
  useEffect(() => {
    if (!showMore) return;
    if (moreButtonRef.current) {
      const rect = moreButtonRef.current.getBoundingClientRect();
      setMoreDropdownPosition({ top: rect.bottom + 8, right: window.innerWidth - rect.right });
    }
    const onClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!moreDropdownRef.current?.contains(target) && !moreButtonRef.current?.contains(target)) {
        setMoreOpenFor(null);
      }
    };
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setMoreOpenFor(null);
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [showMore]);

  const isActive = (href: string) => {
    if (href === '/') return pathname === '/';
    if (href.startsWith('/#')) return false;
    return pathname.startsWith(href);
  };

  return (
    <>


      {/* Main Navigation Bar */}
      <header className="sticky top-0 z-50 bg-[var(--surface)]/95 backdrop-blur-md border-b border-[var(--border)] transition-colors duration-200">
        <div className="max-w-7xl 2xl:max-w-[1600px] mx-auto px-2 sm:px-3 lg:px-6 h-16 sm:h-20 flex items-center justify-between gap-1 sm:gap-1.5 md:gap-2 lg:gap-3 overflow-hidden">
          {/* Zone 1: Brand title wordmark */}
          <Link
            to="/"
            className="flex items-center gap-1 sm:gap-1.5 group whitespace-nowrap flex-shrink min-w-0 md:flex-shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--gold)] rounded-lg p-0.5 sm:p-1 max-w-[100px] sm:max-w-[140px] md:max-w-none"
          >
            <div className="w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 lg:w-10 lg:h-10 rounded-full bg-gradient-to-br from-[var(--gold)] via-[var(--gold-dark)] to-[#785414] p-0.5 shadow-sm group-hover:scale-105 transition-transform flex items-center justify-center flex-shrink-0">
              <div className="w-full h-full rounded-full bg-[#141008] flex items-center justify-center text-[var(--gold)]">
                <span className="font-serif font-bold leading-none text-xs sm:text-sm md:text-base lg:text-lg text-[var(--gold)]">H</span>
              </div>
            </div>
            <div className="flex flex-col min-w-0 flex-1">
              <span className="font-serif text-xs sm:text-sm md:text-base lg:text-lg xl:text-xl font-bold tracking-tight text-[var(--text)] leading-tight truncate">
                Hawi Pictures
              </span>
              <span className="text-[6px] sm:text-[7px] md:text-[8px] lg:text-[9px] tracking-[0.12em] sm:tracking-[0.15em] md:tracking-[0.18em] uppercase font-bold text-[var(--gold-text)] truncate">
                & Bridal Zone
              </span>
            </div>
          </Link>

          {/* Zone 2: Navigation links (tablet and up). Links that do not fit move under "More". */}
          <nav
            ref={navRef}
            className="hidden md:flex flex-1 min-w-0 items-center justify-center gap-5 text-xs 2xl:text-sm font-medium text-[var(--text-muted)] relative"
          >
            {/* Invisible copy used only to measure each label at the current language and font */}
            <div ref={measureRef} aria-hidden="true" className="absolute top-0 left-0 flex gap-5 invisible pointer-events-none whitespace-nowrap">
              {navLinks.map((link) => (
                <span key={link.href} className="py-1 font-bold">{link.label}</span>
              ))}
              <span className="inline-flex items-center gap-1 py-1 font-semibold">
                {t('nav.more')}
                <ChevronDown className="w-3.5 h-3.5" />
              </span>
            </div>

            {navLinks.slice(0, visibleCount ?? navLinks.length).map((link) => {
              const active = isActive(link.href);
              return (
                <Link
                  key={link.href}
                  to={link.href}
                  onClick={(e) => handleLinkClick(link.href, e)}
                  className={`relative py-1 whitespace-nowrap transition-colors hover:text-[var(--text)] ${
                    active ? 'text-[var(--gold)] font-bold' : 'text-[var(--text-muted)]'
                  } ${visibleCount === null ? 'invisible' : ''}`}
                >
                  {link.label}
                  {active && (
                    <span className="absolute bottom-0 left-0 w-full h-0.5 bg-[var(--gold)] rounded-full" />
                  )}
                </Link>
              );
            })}

            {visibleCount !== null && visibleCount < navLinks.length && (
              <button
                ref={moreButtonRef}
                type="button"
                onClick={() => setShowMore(!showMore)}
                aria-haspopup="true"
                aria-expanded={showMore}
                className={`inline-flex items-center gap-1 py-1 whitespace-nowrap font-semibold transition-colors hover:text-[var(--text)] ${
                  navLinks.slice(visibleCount).some((link) => isActive(link.href)) ? 'text-[var(--gold)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {t('nav.more')}
                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${showMore ? 'rotate-180' : ''}`} />
              </button>
            )}

            {mounted && showMore && visibleCount !== null && createPortal(
              <div
                ref={moreDropdownRef}
                style={{ position: 'fixed', top: `${moreDropdownPosition.top}px`, right: `${moreDropdownPosition.right}px`, zIndex: 9999 }}
                className="min-w-[200px] bg-[var(--surface)] rounded-xl shadow-xl border border-[var(--border)] p-2 animate-in fade-in slide-in-from-top-2 duration-200"
              >
                {navLinks.slice(visibleCount).map((link) => {
                  const active = isActive(link.href);
                  return (
                    <Link
                      key={link.href}
                      to={link.href}
                      onClick={(e) => {
                        handleLinkClick(link.href, e);
                        setShowMore(false);
                      }}
                      className={`block px-3 py-2 rounded-lg text-sm whitespace-nowrap transition-colors hover:bg-[var(--card-subtle)] ${
                        active ? 'text-[var(--gold)] font-bold' : 'text-[var(--text)]'
                      }`}
                    >
                      {link.label}
                    </Link>
                  );
                })}
              </div>,
              document.body
            )}
          </nav>

          {/* Zone 3: Actions (Desktop/Tablet - Language Switcher + ThemeToggle + Install App) */}
          <div className="hidden md:flex items-center gap-1 flex-shrink-0">
            {/* Language Switcher Pill */}
            <LanguageSwitcher />

            {/* Theme Toggle Button */}
            <ThemeToggle />

            {/* Staff login / dashboard */}
            <Link
              to="/admin"
              title={adminLabel}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[var(--text)] bg-[var(--card-subtle)] hover:bg-[var(--border)] border border-[var(--border)] rounded-full transition-colors whitespace-nowrap"
            >
              <AdminIcon className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span className="hidden lg:inline">{adminLabel}</span>
            </Link>

            {/* Install App Button */}
            <PWAInstallButton variant="navbar" />
          </div>

          {/* Mobile Header Right (Install App + LanguageSwitcher + ThemeToggle + Hamburger) */}
          <div className="flex md:hidden items-center gap-1 flex-shrink-0">
            <div className="relative">
              {/* Animated Glow Effect */}
              <div className="absolute -inset-0.5 bg-gradient-to-r from-[var(--gold)] via-[var(--gold-dark)] to-[var(--gold)] rounded-lg opacity-40 blur-sm animate-pulse" />
              
              {/* Install App Button with Animation */}
              <PWAInstallButton 
                variant="navbar" 
                className="relative inline-flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-bold text-[#141008] bg-gradient-to-r from-[var(--gold)] via-[#FCD535] to-[var(--gold-dark)] rounded-lg shadow-md hover:brightness-110 transition-all animate-bounce-slow whitespace-nowrap" 
              />
            </div>
            <LanguageSwitcher compact />
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="p-1.5 text-[var(--text)] hover:bg-[var(--card-subtle)] rounded-lg focus:outline-none flex-shrink-0"
              aria-label="Toggle mobile menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Navigation Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[var(--surface)] border-b border-[var(--border)] px-4 pt-3 pb-6 space-y-4 shadow-lg animate-in fade-in">
            <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--border)]">
              <span className="text-xs font-medium text-[var(--text-muted)]">{t('nav.preferences')}</span>
              <div className="flex items-center gap-2">
                <LanguageSwitcher />
                <ThemeToggle />
              </div>
            </div>

            <div className="space-y-1">
              {navLinks.map((link) => {
                const active = isActive(link.href);
                return (
                  <Link
                    key={link.href}
                    to={link.href}
                    onClick={(e) => handleLinkClick(link.href, e)}
                    className={`block px-3 py-2.5 rounded-lg text-base font-medium transition-colors ${
                      active
                        ? 'bg-[var(--card-subtle)] text-[var(--gold)] font-bold'
                        : 'text-[var(--text)] hover:bg-[var(--card-subtle)]'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
              <Link
                to="/admin"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center gap-2 px-3 py-2.5 rounded-lg text-base font-medium text-[var(--text)] hover:bg-[var(--card-subtle)] transition-colors"
              >
                <AdminIcon className="w-4 h-4 text-[var(--gold)]" />
                {adminLabel}
              </Link>
            </div>

            {/* Install App - Prominent with Animation */}
            <div className="pt-2 border-t border-[var(--border)]">
              <div className="relative">
                {/* Animated Glow Effect */}
                <div className="absolute -inset-1 bg-gradient-to-r from-[var(--gold)] via-[var(--gold-dark)] to-[var(--gold)] rounded-xl opacity-30 blur animate-pulse" />
                
                {/* Install App Button */}
                <PWAInstallButton 
                  variant="compact" 
                  className="relative w-full justify-center px-4 py-3.5 rounded-xl text-base font-bold text-[#141008] bg-gradient-to-r from-[var(--gold)] via-[#FCD535] to-[var(--gold-dark)] hover:brightness-110 shadow-lg transition-all flex items-center gap-2 animate-bounce-slow" 
                />
              </div>
              
              <p className="text-[10px] text-center text-[var(--text-muted)] mt-2 px-2">
                {language === 'om' ? 'App Hawi akka bilbila kee irratti fe\'adhuu dandeessu' : language === 'am' ? 'የሃዊ መተግበሪያን በስልክዎ ላይ ይጫኑ' : 'Install Hawi app on your phone for faster access'}
              </p>
            </div>

            <div className="pt-3 border-t border-[var(--border)]">
              {/* Book Now - Prominent in Mobile Menu */}
              <Link
                to="/booking"
                onClick={() => setMobileMenuOpen(false)}
                className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-base font-bold text-[#141008] bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] hover:brightness-110 shadow-md transition-all"
              >
                <Calendar className="w-4 h-4 text-[#141008]" />
                {t('nav.booking')}
              </Link>
            </div>

            {/* Mobile Call Buttons */}
            <div className="pt-2 border-t border-[var(--border)] space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] px-1">
                {t('nav.directStudioLines')}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <a
                  href={`tel:${contactPhones[0].raw}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-[var(--text)]"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[var(--card-subtle)] flex items-center justify-center text-[var(--gold)]">
                      <Phone className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-[var(--text-muted)]">
                        {t('nav.callStudio')}
                      </div>
                      <div className="text-sm font-semibold font-mono tabular-nums">
                        {contactPhones[0].display}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[var(--gold)]">{t('common.tapToCall')}</span>
                </a>

                <a
                  href={`tel:${contactPhones[1].raw}`}
                  className="flex items-center justify-between p-3 rounded-xl bg-[var(--card)] border border-[var(--border)] text-[var(--text)]"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[var(--card-subtle)] flex items-center justify-center text-[var(--gold)]">
                      <Heart className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-medium text-[var(--text-muted)]">
                        {t('nav.callSalon')}
                      </div>
                      <div className="text-sm font-semibold font-mono tabular-nums">
                        {contactPhones[1].display}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-[var(--gold)]">{t('common.tapToCall')}</span>
                </a>
              </div>
            </div>
          </div>
        )}
      </header>
    </>
  );
}
