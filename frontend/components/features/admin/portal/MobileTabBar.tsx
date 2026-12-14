import React from 'react';
import { Menu, X } from 'lucide-react';

export interface MobileTab<T extends string> {
  id: T;
  label: string;
  icon: React.ElementType;
  badge?: number | string;
}

/**
 * Phones only (hidden from md up): a bottom bar with the role's most-used pages, plus "More",
 * which opens the full sidebar menu. Sits above the open menu so "More" also closes it.
 */
export default function MobileTabBar<T extends string>({ tabs, active, onSelect, menuOpen, onToggleMenu }: {
  tabs: Array<MobileTab<T>>;
  active: T;
  onSelect: (id: T) => void;
  menuOpen: boolean;
  onToggleMenu: () => void;
}) {
  const items = [...tabs.map((t) => ({ ...t, isMore: false })), { id: '__more' as T, label: menuOpen ? 'Close' : 'More', icon: menuOpen ? X : Menu, isMore: true, badge: undefined }];

  return (
    <nav
      aria-label="Quick navigation"
      className="md:hidden fixed bottom-0 inset-x-0 z-[60] bg-[var(--surface)]/95 backdrop-blur border-t border-[var(--border)] shadow-[0_-4px_16px_rgba(0,0,0,0.06)]"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <ul className="grid" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map(({ id, label, icon: Icon, badge, isMore }) => {
          const selected = isMore ? menuOpen : !menuOpen && active === id;
          return (
            <li key={id}>
              <button
                type="button"
                onClick={() => (isMore ? onToggleMenu() : onSelect(id))}
                aria-current={!isMore && selected ? 'page' : undefined}
                aria-expanded={isMore ? menuOpen : undefined}
                className={`relative w-full flex flex-col items-center justify-center gap-0.5 pt-2 pb-1.5 min-h-14 text-[10px] font-semibold transition-colors ${
                  selected ? 'text-[var(--gold-text)]' : 'text-[var(--text-muted)] active:text-[var(--text)]'
                }`}
              >
                {selected && <span className="absolute top-0 inset-x-4 h-0.5 rounded-full bg-[var(--gold)]" aria-hidden="true" />}
                <span className="relative">
                  <Icon className={`w-5 h-5 ${selected ? 'text-[var(--gold)]' : ''}`} aria-hidden="true" />
                  {badge !== undefined && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-4 h-4 px-1 rounded-full bg-[var(--gold)] text-black text-[9px] font-bold flex items-center justify-center leading-none">
                      {typeof badge === 'number' && badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </span>
                <span className="max-w-full truncate px-0.5">{label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
