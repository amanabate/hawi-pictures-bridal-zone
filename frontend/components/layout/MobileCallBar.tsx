import React from 'react';
import { Link } from 'react-router';
import { Phone, Calendar } from 'lucide-react';
import { useLanguage } from '@/lib/language-context';
import { useContactPhones } from '@/lib/studio-contact';

export default function MobileCallBar() {
  const contactPhones = useContactPhones();
  const { t } = useLanguage();

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface)]/95 backdrop-blur-md border-t border-[var(--border)] p-2.5 sm:hidden shadow-2xl transition-colors duration-200">
      <div className="grid grid-cols-3 gap-2">
        <a
          href={`tel:${contactPhones[0].raw}`}
          className="flex flex-col items-center justify-center py-1.5 px-1 rounded-lg bg-[var(--card-subtle)] text-[var(--text)] active:opacity-80 transition-colors"
          title={t('mobileBar.callStudio')}
        >
          <Phone className="w-4 h-4 text-[var(--gold)] mb-0.5" />
          <span className="text-[10px] font-semibold leading-none tabular-nums">{contactPhones[0].display}</span>
          <span className="text-[9px] text-[var(--text-muted)] leading-none mt-0.5">{t('mobileBar.callStudio')}</span>
        </a>

        <a
          href={`tel:${contactPhones[1].raw}`}
          className="flex flex-col items-center justify-center py-1.5 px-1 rounded-lg bg-[var(--card-subtle)] text-[var(--text)] active:opacity-80 transition-colors"
          title={t('mobileBar.callSalon')}
        >
          <Phone className="w-4 h-4 text-[var(--gold)] mb-0.5" />
          <span className="text-[10px] font-semibold leading-none tabular-nums">{contactPhones[1].display}</span>
          <span className="text-[9px] text-[var(--text-muted)] leading-none mt-0.5">{t('mobileBar.callSalon')}</span>
        </a>

        <Link
          to="/booking"
          className="flex flex-col items-center justify-center py-1.5 px-1 rounded-lg bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] text-[#141008] font-bold active:opacity-90 shadow-sm transition-all"
        >
          <Calendar className="w-4 h-4 text-[#141008] mb-0.5" />
          <span className="text-[11px] font-bold leading-none">{t('mobileBar.bookNow')}</span>
          <span className="text-[9px] text-[#141008]/80 leading-none mt-0.5">{t('booking.selectDateLabel')}</span>
        </Link>
      </div>
    </div>
  );
}
