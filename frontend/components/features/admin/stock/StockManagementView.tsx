import React, { useEffect, useState } from 'react';
import { BarChart3, Boxes, ClipboardList, FolderOpen, History, LayoutDashboard, ShoppingCart } from 'lucide-react';
import OverviewTab from './OverviewTab';
import CategoriesTab from './CategoriesTab';
import PurchasesTab from './PurchasesTab';
import UsageTab from './UsageTab';
import HistoryTab from './HistoryTab';
import ReportsTab from './ReportsTab';
import { useStockMeta } from './hooks';

export type StockTab = 'overview' | 'categories' | 'products' | 'purchases' | 'usage' | 'history' | 'reports';

const TABS: Array<{ id: StockTab; label: string; Icon: React.ElementType }> = [
  { id: 'overview', label: 'Overview', Icon: LayoutDashboard },
  { id: 'categories', label: 'Categories', Icon: FolderOpen },
  { id: 'products', label: 'Products', Icon: Boxes },
  { id: 'purchases', label: 'Stock Purchases', Icon: ShoppingCart },
  { id: 'usage', label: 'Stock Usage', Icon: ClipboardList },
  { id: 'history', label: 'Stock History', Icon: History },
  { id: 'reports', label: 'Reports', Icon: BarChart3 }
];

/**
 * Stock Management for the owner and stock managers (the API refuses everyone else).
 * The owner switches sections with the tabs here; the Stock Manager portal drives `tab` from its own sidebar.
 */
export default function StockManagementView({ tab: controlledTab, onTabChange, focusProduct = null }: {
  tab?: StockTab;
  onTabChange?: (t: StockTab, productId?: number) => void;
  /** Open this product's details on arrival (from a dashboard alert or movement). */
  focusProduct?: number | null;
} = {}) {
  const [ownTab, setOwnTab] = useState<StockTab>('overview');
  const tab = controlledTab ?? ownTab;
  const setTab = (t: StockTab) => (onTabChange ? onTabChange(t) : setOwnTab(t));
  const [focusProductId, setFocusProductId] = useState<number | null>(focusProduct);
  const { meta } = useStockMeta();
  const [toast, setToast] = useState('');

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 4500);
    return () => window.clearTimeout(t);
  }, [toast]);

  const openProduct = (id: number) => {
    setFocusProductId(id);
    if (onTabChange) onTabChange('products', id);
    else setTab('products');
  };

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      {toast && (
        <div role="status" className="fixed top-5 right-5 z-[60] bg-[var(--surface)] text-[var(--text)] border-2 border-[var(--gold)] px-4 py-3 rounded-2xl shadow-2xl text-xs font-semibold max-w-sm">{toast}</div>
      )}
      <div className="pb-4 border-b border-[var(--border)]">
        <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)]">{controlledTab ? TABS.find((t) => t.id === tab)?.label : 'Stock Management'}</h1>
        <p className="text-xs text-[var(--text-muted)] mt-1">Categories and products, purchases, usage and stock history. Every quantity changes only through a recorded movement.</p>
      </div>

      {!controlledTab && <div role="tablist" aria-label="Stock sections" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] -mt-2">
        {TABS.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setFocusProductId(null);
            }}
            className={`relative inline-flex items-center gap-2 px-3.5 py-3 text-xs sm:text-sm font-semibold whitespace-nowrap ${tab === id ? 'text-[var(--gold-text)]' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
          >
            <Icon className="w-4 h-4" /> {label}
            {tab === id && <span className="absolute left-2 right-2 -bottom-px h-0.5 rounded-full bg-[var(--gold)]" />}
          </button>
        ))}
      </div>}

      {tab === 'overview' && <OverviewTab onNavigate={setTab} onOpenProduct={openProduct} />}
      {tab === 'categories' && <CategoriesTab meta={meta} focusProductId={focusProductId} onFocusDone={() => setFocusProductId(null)} onToast={setToast} />}
      {tab === 'products' && <CategoriesTab productsOnly meta={meta} focusProductId={focusProductId} onFocusDone={() => setFocusProductId(null)} onToast={setToast} />}
      {tab === 'purchases' && <PurchasesTab meta={meta} onToast={setToast} />}
      {tab === 'usage' && <UsageTab meta={meta} onToast={setToast} />}
      {tab === 'history' && <HistoryTab meta={meta} onToast={setToast} onOpenProduct={openProduct} />}
      {tab === 'reports' && <ReportsTab meta={meta} />}
    </div>
  );
}
