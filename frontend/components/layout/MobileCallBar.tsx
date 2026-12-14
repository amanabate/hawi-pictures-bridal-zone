import React from 'react';
import { Link } from 'react-router';
import { Phone, Calendar } from 'lucide-react';
import { useLanguage } from '@/lib/language-context';
import { useContactPhones } from '@/lib/studio-contact';

export default function MobileCallBar() {
  const contactPhones = useContactPhones();
  const { t } = useLanguage();

  return (
    <div className="fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface)]/98 backdrop-blur-lg border-t border-[var(--border)] px-3 py-2 sm:hidden shadow-lg transition-colors duration-200">
      <div className="max-w-md mx-auto grid grid-cols-3 gap-2">
        {/* Call Studio */}
        <a
          href={`tel:${contactPhones[0].raw}`}
          className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-[var(--card-subtle)] hover:bg-[var(--border)] border border-[var(--border)] text-[var(--text)] active:scale-95 transition-all"
          title={t('mobileBar.callStudio')}
        >
          <Phone className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
          <div className="flex flex-col items-start min-w-0">
            <span className="text-[9px] font-semibold leading-none tabular-nums truncate w-full">{contactPhones[0].display}</span>
            <span className="text-[8px] text-[var(--text-muted)] leading-none mt-0.5 truncate w-full">Studio</span>
          </div>
        </a>

        {/* Call Salon */}
        <a
          href={`tel:${contactPhones[1].raw}`}
          className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-[var(--card-subtle)] hover:bg-[var(--border)] border border-[var(--border)] text-[var(--text)] active:scale-95 transition-all"
          title={t('mobileBar.callSalon')}
        >
          <Phone className="w-3.5 h-3.5 text-[var(--gold)] shrink-0" />
          <div className="flex flex-col items-start min-w-0">
            <span className="text-[9px] font-semibold leading-none tabular-nums truncate w-full">{contactPhones[1].display}</span>
            <span className="text-[8px] text-[var(--text-muted)] leading-none mt-0.5 truncate w-full">Salon</span>
          </div>
        </a>

        {/* Book Now */}
        <Link
          to="/booking"
          className="flex items-center justify-center gap-1.5 px-2 py-2 rounded-lg bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] text-[#141008] font-bold active:scale-95 shadow-md hover:shadow-lg transition-all"
        >
          <Calendar className="w-4 h-4 text-[#141008] shrink-0" />
          <div className="flex flex-col items-start">
            <span className="text-[10px] font-bold leading-tight">{t('mobileBar.bookNow')}</span>
            <span className="text-[8px] text-[#141008]/70 leading-none">Quick</span>
          </div>
        </Link>
      </div>
    </div>
  );
}
