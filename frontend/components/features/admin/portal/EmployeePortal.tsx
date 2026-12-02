import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { BarChart3, Bell, Boxes, Camera, FolderOpen, History, LayoutDashboard, LogOut, Menu, Package, Send, ShoppingCart, Sparkles, Undo2, UserCheck, Wallet, X } from 'lucide-react';
import { useAdminAuth } from '@/lib/admin-auth-context';
import ThemeToggle from '@/components/ThemeToggle';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { announceUnreadChanged, NEW_NOTIFICATION_EVENT, notificationsApi, StudioNotification, useUnreadNotifications } from '@/lib/portal';
import { isNotificationSoundEnabled, playNotificationSound, unlockNotificationSound } from '@/lib/notification-sound';
import { plainButton } from '../employees/ui';
import EmployeeDashboard from './EmployeeDashboard';
import MyAssignmentsView from './MyAssignmentsView';
import NotificationsView from './NotificationsView';
import MySalaryView from './MySalaryView';
import MyStockView from './MyStockView';
import MobileTabBar from './MobileTabBar';
import ProfilePanel from './ProfilePanel';
import StockManagementView, { StockTab } from '../stock/StockManagementView';
import OverviewTab from '../stock/OverviewTab';

type StockSection = Exclude<StockTab, 'overview'>;
type Tab = 'dashboard' | 'work' | 'mystock' | 'notifications' | 'salary' | 'profile' | `stock:${StockSection}`;

const STOCK_ITEMS: Array<{ section: StockSection; label: string; icon: React.ElementType }> = [
  { section: 'categories', label: 'Categories', icon: FolderOpen },
  { section: 'products', label: 'Products', icon: Boxes },
  { section: 'purchases', label: 'Stock Purchases', icon: ShoppingCart },
  { section: 'distribution', label: 'Stock Distribution', icon: Send },
  { section: 'returns', label: 'Stock Returns', icon: Undo2 },
  { section: 'history', label: 'Stock History', icon: History },
  { section: 'reports', label: 'Reports', icon: BarChart3 }
];

/**
 * Portal for employee logins (camera man, makeup artist, cleaner, stock manager). The sidebar follows the job:
 *   Camera Man:    Dashboard · My Assigned · My Stock · Notifications · My Salary
 *   Makeup Artist: Dashboard · My Bookings · My Stock · Notifications · My Salary
 *   Cleaner:       Dashboard · My Stock · Notifications · My Salary
 *   Stock Manager: Dashboard · Categories · Products · Stock Purchases · Stock Distribution · Stock Returns ·
 *                  Stock History · Reports · Notifications · My Salary
 * The API enforces the same limits; hiding links is only the visible half.
 */
export default function EmployeePortal() {
  const { user, logout } = useAdminAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [focusAssignment, setFocusAssignment] = useState<number | null>(null);
  const [focusProduct, setFocusProduct] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [toast, setToast] = useState('');
  const unread = useUnreadNotifications();

  const job = user?.employeeRole ?? null;
  const workLabel = job === 'makeup_artist' ? 'My Bookings' : job === 'camera_man' ? 'My Assigned' : null;
  const isStockManager = user?.role === 'Stock Manager';
  const items: Array<{ id: Tab; label: string; icon: React.ElementType; badge?: number }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    ...(workLabel ? [{ id: 'work' as Tab, label: workLabel, icon: job === 'makeup_artist' ? Sparkles : Camera }] : []),
    ...(isStockManager ? STOCK_ITEMS.map((s) => ({ id: `stock:${s.section}` as Tab, label: s.label, icon: s.icon })) : [{ id: 'mystock' as Tab, label: 'My Stock', icon: Package }]),
    { id: 'notifications', label: 'Notifications', icon: Bell, badge: unread || undefined },
    { id: 'salary', label: 'My Salary', icon: Wallet }
  ];
  // Phones: the pages used most; the rest are under "More".
  const mobileIds: Tab[] = isStockManager ? ['dashboard', 'stock:products', 'stock:distribution', 'notifications'] : items.map((i) => i.id).filter((id) => id !== 'salary' || items.length <= 5);
  const stockSection = tab.startsWith('stock:') ? (tab.slice(6) as StockSection) : null;
  const goStock = (t: StockTab, productId?: number) => {
    setFocusProduct(productId ?? null);
    go(t === 'overview' ? 'dashboard' : (`stock:${t}` as Tab));
  };

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 6000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Something new arrived (salary paid, new assignment…): pop it up with a chime.
  useEffect(() => {
    const unlock = () => unlockNotificationSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    const onNew = (e: Event) => {
      const n = (e as CustomEvent<StudioNotification>).detail;
      if (!n) return;
      if (isNotificationSoundEnabled()) void playNotificationSound();
      setToast(`🔔 ${n.title} — ${n.body}`);
    };
    window.addEventListener(NEW_NOTIFICATION_EVENT, onNew);
    return () => {
      window.removeEventListener(NEW_NOTIFICATION_EVENT, onNew);
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const go = (next: Tab, assignmentId?: number) => {
    setTab(next);
    setFocusAssignment(assignmentId ?? null);
    setMenuOpen(false);
  };

  // A notification about a booking opens that assignment (camera men and makeup artists).
  const openNotification = async (n: StudioNotification) => {
    if (!n.readAt) {
      await notificationsApi.read(n.id).catch(() => undefined);
      announceUnreadChanged();
    }
    if (n.kind.startsWith('salary')) go('salary');
    else if (n.kind.startsWith('stock_') && isStockManager) go('stock:products');
    else if (n.bookingId && workLabel) go('work');
    else go('notifications');
  };

  const signOut = () => {
    logout();
    navigate('/admin');
  };

  const title = items.find((i) => i.id === tab)?.label ?? 'Profile & Password';

  const nav = (
    <nav className="flex-1 p-4 space-y-1 overflow-y-auto" aria-label="Employee menu">
      {items.map(({ id, label, icon: Icon, badge }) => {
        const active = tab === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => go(id)}
            aria-current={active ? 'page' : undefined}
            className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
              active ? 'bg-[var(--card-subtle)] text-[var(--gold)] border border-[var(--gold)]/30 shadow-sm' : 'text-[var(--text-muted)] hover:bg-[var(--card-subtle)] hover:text-[var(--text)]'
            }`}
          >
            <span className="flex items-center gap-3">
              <Icon className={`w-4 h-4 ${active ? 'text-[var(--gold)]' : ''}`} />
              {label}
            </span>
            {badge !== undefined && <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--gold)] text-black">{badge}</span>}
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col md:flex-row">
      {toast && (
        <div role="status" className="fixed top-5 right-5 z-50 bg-[var(--surface)] border-2 border-[var(--gold)] px-4 py-3 rounded-2xl shadow-2xl text-xs font-semibold">{toast}</div>
      )}

      {/* Mobile header */}
      <div className="md:hidden flex items-center justify-between p-4 bg-[var(--surface)] border-b border-[var(--border)]">
        <div>
          <span className="font-serif text-lg font-bold">Hawi Team</span>
          <span className="block text-[10px] text-[var(--gold-text)] font-semibold uppercase tracking-wider">{user?.employeeRoleLabel ?? 'Staff'}</span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => go('notifications')} className="relative p-2 rounded-lg border border-[var(--border)]" aria-label={`Notifications, ${unread} unread`}>
            <Bell className="w-5 h-5" />
            {unread > 0 && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[var(--gold)] text-black text-[9px] font-bold flex items-center justify-center">{unread}</span>}
          </button>
          <button type="button" onClick={() => setMenuOpen((o) => !o)} className="p-2 rounded-lg border border-[var(--border)]" aria-label="Toggle menu">
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      <aside className={`${menuOpen ? 'fixed' : 'hidden'} md:flex md:sticky top-0 left-0 w-full md:w-64 h-screen bg-[var(--surface)] border-r border-[var(--border)] flex-shrink-0 flex flex-col z-50 pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-0`}>
        <div className="p-6 border-b border-[var(--border)]">
          <Link to="/" className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[var(--card-subtle)] border border-[var(--gold)] flex items-center justify-center">
              <span className="font-serif font-bold text-lg text-[var(--gold)]">H</span>
            </div>
            <div>
              <span className="font-serif text-xl font-bold block leading-none">Hawi Team</span>
              <span className="text-[10px] tracking-[0.2em] uppercase font-bold text-[var(--gold-text)] block mt-1">Pictures & Bridal Zone</span>
            </div>
          </Link>
        </div>
        {nav}
        <div className="p-4 border-t border-[var(--border)] space-y-2">
          <button type="button" onClick={() => go('profile')} className="w-full flex items-center gap-3 p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-left hover:border-[var(--gold)]/50" title="Profile & Password">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[var(--gold)] to-[#AA771C] flex items-center justify-center text-white font-bold text-sm">
              <UserCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">{user?.name}</div>
              <div className="text-[10px] text-[var(--text-muted)] truncate">{user?.employeeRoleLabel ?? 'Staff'} · Profile & Password</div>
            </div>
          </button>
          <button type="button" onClick={() => setConfirmLogout(true)} className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 border border-red-500/30">
            <LogOut className="w-3.5 h-3.5" /> Logout
          </button>
        </div>
      </aside>

      <main className="flex-1 min-h-screen overflow-y-auto pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        <div className="hidden md:flex items-center justify-between gap-4 px-8 py-4 bg-[var(--surface)] border-b border-[var(--border)]">
          <h1 className="font-serif text-xl font-bold">{title}</h1>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => go('notifications')} className="relative p-2 rounded-xl border border-[var(--border)] hover:bg-[var(--card-subtle)]" aria-label={`Notifications, ${unread} unread`}>
              <Bell className="w-4 h-4" />
              {unread > 0 && <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[var(--gold)] text-black text-[9px] font-bold flex items-center justify-center">{unread}</span>}
            </button>
            <LanguageSwitcher />
            <ThemeToggle />
          </div>
        </div>
        <div className="p-4 sm:p-6 lg:p-8">
          {tab === 'dashboard' && (
            <EmployeeDashboard onNavigate={go} onOpenNotification={openNotification} onToast={setToast}>
              {isStockManager && <OverviewTab onNavigate={(t) => goStock(t)} onOpenProduct={(id) => goStock('products', id)} />}
            </EmployeeDashboard>
          )}
          {stockSection && isStockManager && <StockManagementView key={`${stockSection}-${focusProduct ?? ''}`} tab={stockSection} focusProduct={focusProduct} onTabChange={goStock} />}
          {tab === 'work' && workLabel && <MyAssignmentsView key={focusAssignment ?? 'list'} title={workLabel} focusId={focusAssignment} onChanged={() => setToast('Progress saved. The studio has been updated.')} />}
          {tab === 'notifications' && (
            <NotificationsView
              onOpenBooking={workLabel ? () => go('work') : undefined}
              onOpenNotification={(n) => {
                if (n.kind.startsWith('salary')) { go('salary'); return true; }
                return false;
              }}
            />
          )}
          {tab === 'mystock' && !isStockManager && <MyStockView />}
          {tab === 'salary' && <MySalaryView />}
          {tab === 'profile' && user && (
            <ProfilePanel
              name={user.name}
              username={user.username}
              roleLabel={user.employeeRoleLabel ?? 'Staff'}
              details={[['Employee ID', user.employeeCode], ['Phone', user.phone], ['Email', user.email]]}
              onSaved={setToast}
            />
          )}
        </div>
      </main>

      {/* Phones: every page of the employee menu in the bottom bar; "More" opens profile and logout. */}
      <MobileTabBar
        tabs={items.filter((i) => mobileIds.includes(i.id)).map(({ id, label, icon, badge }) => ({ id, label: id === 'notifications' ? 'Alerts' : label.replace('Stock ', ''), icon, badge }))}
        active={tab}
        menuOpen={menuOpen}
        onToggleMenu={() => setMenuOpen((o) => !o)}
        onSelect={(id) => {
          go(id);
          window.scrollTo({ top: 0 });
        }}
      />

      {confirmLogout && (
        <div role="dialog" aria-modal="true" aria-labelledby="emp-logout" className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60" onClick={() => setConfirmLogout(false)}>
          <div className="w-full max-w-sm bg-[var(--surface)] border border-[var(--border)] rounded-2xl p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
            <h3 id="emp-logout" className="font-serif text-lg font-bold">Sign out?</h3>
            <p className="text-sm text-[var(--text-muted)]">Signed in as {user?.name} ({user?.username}).</p>
            <div className="flex gap-2">
              <button type="button" className={`${plainButton} flex-1`} onClick={() => setConfirmLogout(false)}>Cancel</button>
              <button type="button" className="flex-1 px-4 py-2 rounded-xl text-xs font-bold text-white bg-red-500 hover:bg-red-600" onClick={signOut}>Yes, Logout</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
