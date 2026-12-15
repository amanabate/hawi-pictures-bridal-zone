import React, { useState, useRef, useEffect, memo, useCallback, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useLanguage } from '@/lib/language-context';
import { LanguageCode } from '@/locales';
import { Globe, ChevronDown } from 'lucide-react';

const LANGUAGES: Array<{ code: LanguageCode; label: string; short: string }> = [
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'om', label: 'Afaan Oromoo', short: 'OM' },
  { code: 'am', label: 'አማርኛ (Amharic)', short: 'AM' },
];

/**
 * Language switcher - memoized and optimized with useCallback
 */
const LanguageSwitcher = memo<{ compact?: boolean }>(({ compact = false }) => {
  const { language, setLanguage } = useLanguage();
  const [isOpen, setIsOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0, right: 0 });

  useEffect(() => {
    setMounted(true);
  }, []);

  // Memoize current language info
  const currentLanguage = useMemo(
    () => LANGUAGES.find((l) => l.code === language) || LANGUAGES[0],
    [language]
  );

  // Update dropdown position when opened - using useCallback
  const updateDropdownPosition = useCallback(() => {
    if (buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setDropdownPosition({
        top: rect.bottom + 8,
        left: rect.left,
        right: window.innerWidth - rect.right,
      });
    }
  }, []);

  useEffect(() => {
    if (isOpen) {
      updateDropdownPosition();
    }
  }, [isOpen, updateDropdownPosition]);

  // Close dropdown when clicking outside, pressing Escape, or scrolling - optimized
  useEffect(() => {
    if (!isOpen) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    // Throttle scroll handler for better performance
    let scrollTimeout: ReturnType<typeof setTimeout> | null = null;
    const handleScroll = () => {
      if (scrollTimeout) return;
      scrollTimeout = setTimeout(() => {
        updateDropdownPosition();
        scrollTimeout = null;
      }, 16); // ~60fps
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleScroll);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleScroll);
      if (scrollTimeout) clearTimeout(scrollTimeout);
    };
  }, [isOpen, updateDropdownPosition]);

  const handleLanguageChange = useCallback((code: LanguageCode) => {
    setLanguage(code);
    setIsOpen(false);
  }, [setLanguage]);

  const handleToggle = useCallback(() => {
    setIsOpen(prev => !prev);
  }, []);

  const dropdown = isOpen && mounted ? (
    <div
      ref={dropdownRef}
      style={{
        position: 'fixed',
        top: `${dropdownPosition.top}px`,
        right: `${dropdownPosition.right}px`,
        zIndex: 9999,
      }}
      className="w-48 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200"
    >
      <div className="py-1">
        {LANGUAGES.map((lang) => {
          const isActive = language === lang.code;
          return (
            <LanguageOption
              key={lang.code}
              lang={lang}
              isActive={isActive}
              onClick={handleLanguageChange}
            />
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={handleToggle}
        className="inline-flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-2 rounded-full bg-[var(--card-subtle)] hover:bg-[var(--border)] border border-[var(--border)] transition-colors flex-shrink-0 relative z-10"
        aria-label="Select language"
        aria-expanded={isOpen}
        aria-haspopup="true"
      >
        <Globe className="w-4 h-4 sm:w-4.5 sm:h-4.5 text-[var(--gold)]" />
        {!compact && (
          <>
            <span className="text-xs sm:text-sm font-bold text-[var(--text)]">
              {currentLanguage.short}
            </span>
            <ChevronDown className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </>
        )}
      </button>

      {mounted && typeof document !== 'undefined' && dropdown && createPortal(dropdown, document.body)}
    </>
  );
});

LanguageSwitcher.displayName = 'LanguageSwitcher';

interface LanguageOptionProps {
  lang: { code: LanguageCode; label: string; short: string };
  isActive: boolean;
  onClick: (code: LanguageCode) => void;
}

/**
 * Individual language option - memoized
 */
const LanguageOption = memo<LanguageOptionProps>(({ lang, isActive, onClick }) => {
  const handleClick = useCallback(() => {
    onClick(lang.code);
  }, [onClick, lang.code]);

  return (
    <button
      type="button"
      onClick={handleClick}
      className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
        isActive
          ? 'bg-[var(--gold)]/10 text-[var(--gold)] font-bold'
          : 'text-[var(--text)] hover:bg-[var(--card-subtle)]'
      }`}
    >
      <div className="flex items-center gap-3">
        <span className="text-xs font-bold w-6">{lang.short}</span>
        <span className="text-sm">{lang.label}</span>
      </div>
      {isActive && (
        <div className="w-2 h-2 rounded-full bg-[var(--gold)]" />
      )}
    </button>
  );
});

LanguageOption.displayName = 'LanguageOption';

export default LanguageSwitcher;
