import React, { useState, useSyncExternalStore, useMemo, useEffect, useCallback } from 'react';
import { Link } from 'react-router';
import { useNavigate } from 'react-router';
import { useAdminAuth } from '@/lib/admin-auth-context';
import {
  LayoutDashboard,
  FileText,
  Calendar as CalendarIcon,
  Image as ImageIcon,
  Star,
  Users,
  Settings,
  Clock,
  CheckCircle2,
  XCircle,
  Coins,
  Phone,
  Search,
  Eye,
  Trash2,
  RotateCcw,
  Check,
  X,
  MapPin,
  CreditCard,
  Building,
  Menu,
  ChevronRight,
  ExternalLink,
  Crown,
  Heart,
  History,
  Shield,
  Send,
  AlertTriangle,
  AlertCircle,
  Copy,
  Bell,
  BellOff,
  LogOut,
  Package,
  Plus,
  Volume2,
  VolumeX,
  Banknote,
  UserCog,
  ClipboardList,
  Wallet,
  Boxes
} from 'lucide-react';
import {
  Booking,
  getBookings,
  subscribeBookings,
  EMPTY_BOOKINGS,
  expireStaleBookings,
  updateBookingStatus,
  updateBooking,
  markBookingNotified,
  deleteBooking,
  refreshBookings,
  recordBookingPayment
} from '@/lib/storage';
import {
  useManagedPackages,
  useManagedGallery,
  useActivityLogs
} from '@/lib/data-store';
import { formatTelegramMessage, formatConfirmedMessage, buildTelegramUrl, TELEGRAM_TEMPLATES } from '@/lib/client-messages';
import { API_ERROR_EVENT, apiRequest, DATA_CHANGED_EVENT } from '@/lib/api-client';
import ThemeToggle from '@/components/ThemeToggle';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useLanguage } from '@/lib/language-context';
import PackagesManager from './PackagesManager';
import GalleryManager from './GalleryManager';
import ActivityLogView from './ActivityLogView';
import StudioContactSettings from './StudioContactSettings';
import MyProfileSettings from './MyProfileSettings';
import AdminBookingForm from './AdminBookingForm';
import FinanceView from './FinanceView';
import EmployeesView from './employees/EmployeesView';
import EmployeePortal from './portal/EmployeePortal';
import DeskDashboard from './portal/DeskDashboard';
import CustomersView from './portal/CustomersView';
import CalendarView from './portal/CalendarView';
import NotificationsView from './portal/NotificationsView';
import MySalaryView from './portal/MySalaryView';
import MyStockView from './portal/MyStockView';
import AssignmentsTracker from './portal/AssignmentsTracker';
import ProfilePanel from './portal/ProfilePanel';
import StaffPermissionsSettings from './portal/StaffPermissionsSettings';
import StockManagementView from './stock/StockManagementView';
import MobileTabBar, { MobileTab } from './portal/MobileTabBar';
import { BookingDetailsEditor, BookingTeamPanel } from './portal/BookingTeamPanel';
import { announceUnreadChanged, NEW_NOTIFICATION_EVENT, notificationsApi, StudioNotification, useCanRecordPayments, useUnreadNotifications } from '@/lib/portal';
import { employeesApi } from '@/lib/employees';
import { usePaymentMethods } from '@/lib/studio-contact';
import { isNotificationSoundEnabled, playNotificationSound, setNotificationSoundEnabled, unlockNotificationSound } from '@/lib/notification-sound';
import { usePWA } from '@/lib/use-pwa';
import { disablePush, enablePush, isPushSupported, sendTestPush, syncPushSubscription } from '@/lib/push-notifications';

type NavTab =
  | 'Dashboard'
  | 'Bookings'
  | 'Calendar'
  | 'Payments'
  | 'Finance'
  | 'Packages'
  | 'Gallery'
  | 'Activity Log'
  | 'Customers'
  | 'Assignments'
  | 'My Employees'
  | 'Stock Management'
  | 'Notifications'
  | 'My Salary'
  | 'My Stock'
  | 'Settings'
  | 'Profile';

interface ToastState {
  id: string;
  message: string;
  undoAction?: () => void;
}

const COMMON_REASONS = [
  'Payment not received',
  'Wrong amount',
  'Date unavailable',
  'Duplicate submission',
  'Client requested cancellation',
  'Other reason'
];

/**
 * Admin area entry. Employee logins (camera man, makeup artist, cleaner) get the employee portal;
 * the owner and receptionists get the studio dashboard, each with their own sidebar.
 */
export default function AdminDashboard() {
  const { user } = useAdminAuth();
  if (user?.role === 'Staff' || user?.role === 'Stock Manager') return <EmployeePortal />;
  return <StudioDashboard />;
}

function StudioDashboard() {
  const navigate = useNavigate();
  const { logout, user } = useAdminAuth();
  const { t, language, formatCurrency, formatDate } = useLanguage();
  const bookings = useSyncExternalStore(
    subscribeBookings,
    getBookings,
    () => EMPTY_BOOKINGS
  );
  const managedPackages = useManagedPackages();
  const managedGallery = useManagedGallery();
  const activityLogs = useActivityLogs();

  const [activeTab, setActiveTab] = useState<NavTab>('Dashboard');
  const [statusFilter, setStatusFilter] = useState<
    'All' | 'Pending' | 'Confirmed' | 'Completed' | 'Rejected' | 'Cancelled' | 'Expired' | 'Not notified'
  >('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedBooking, setSelectedBooking] = useState<Booking | null>(null);
  // Studio-side booking registration (walk-in / phone clients); staff accounts cannot create bookings.
  const [showBookingForm, setShowBookingForm] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [adminNoteInput, setAdminNoteInput] = useState('');
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'profile' | 'system'>('profile');
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);

  // The signed-in role decides the sidebar (the API enforces the same limits).
  const currentRole: 'Studio Owner' | 'Receptionist' = user?.role === 'Receptionist' ? 'Receptionist' : 'Studio Owner';
  const isOwner = currentRole === 'Studio Owner';
  const unreadNotifications = useUnreadNotifications(Boolean(user));
  // Owner always; a receptionist only while the owner allows it (Settings → Staff permissions).
  const canRecordPayments = useCanRecordPayments(Boolean(user)) ?? isOwner;
  // Customers → New booking: the form opens prefilled with that customer.
  const [bookingFormCustomer, setBookingFormCustomer] = useState<{ fullName: string; phone: string; telegramUsername: string | null } | null>(null);

  // Reason Modal State (for Rejection / Cancellation)
  const [reasonModalTarget, setReasonModalTarget] = useState<{
    booking: Booking;
    action: 'Rejected' | 'Cancelled';
  } | null>(null);
  const [selectedPresetReason, setSelectedPresetReason] = useState(COMMON_REASONS[0]);
  const [customReasonText, setCustomReasonText] = useState('');
  // Cancel: money given back to the client (recorded as a refund in Finance).
  const [refundDraft, setRefundDraft] = useState('');
  // Booking details: record a payment received (balance or any later payment).
  const paymentAccounts = usePaymentMethods();
  const [paymentDraft, setPaymentDraft] = useState<{ bookingId: string; amount: string; method: string; reference: string } | null>(null);
  const [paymentSaving, setPaymentSaving] = useState(false);
  const [paymentError, setPaymentError] = useState('');

  // Telegram Notification Modal State
  const [telegramModalBooking, setTelegramModalBooking] = useState<Booking | null>(null);
  const [editableTelegramMsg, setEditableTelegramMsg] = useState('');
  const [copiedMsg, setCopiedMsg] = useState(false);

  // Toast notification with optional Undo
  const showToast = useCallback((message: string, undoAction?: () => void) => {
    const id = `${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    setToast({ id, message, undoAction });
    setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 5000);
  }, []);

  // Check and auto-expire timed out bookings on component mount
  const userRole = user?.role;
  useEffect(() => {
    // Expiring holds is an owner/receptionist action; staff logins skip it.
    if (!userRole || userRole === 'Staff') return;
    let cancelled = false;
    expireStaleBookings()
      .then((expiredCount) => {
        if (!cancelled && expiredCount > 0) {
          showToast(`${expiredCount} pending reservation(s) past time limit marked as Expired.`);
        }
      })
      .catch((err) => console.warn('[Expire Bookings]', err));
    return () => {
      cancelled = true;
    };
  }, [showToast, userRole]);

  // Background saves that the server rejected (permissions, validation, conflicts) are rolled back; say why.
  useEffect(() => {
    const onApiError = (e: Event) => showToast(`⚠️ ${(e as CustomEvent<{ message: string }>).detail.message}`);
    window.addEventListener(API_ERROR_EVENT, onApiError);
    return () => window.removeEventListener(API_ERROR_EVENT, onApiError);
  }, [showToast]);

  // Browser push alerts for new bookings (server sends them via Web Push when a customer books)
  const [pushPermission, setPushPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    isPushSupported() ? Notification.permission : 'unsupported'
  );
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushLoading, setPushLoading] = useState(false);
  const [pushStatusMessage, setPushStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isPushSupported()) return;
    syncPushSubscription()
      .then(setPushSubscribed)
      .catch((err) => {
        // Subscription exists in the browser but the server refused it (e.g. push not configured).
        setPushSubscribed(false);
        if (err instanceof Error) setPushStatusMessage(err.message);
      });
  }, []);

  const handleTogglePushNotifications = async () => {
    if (!isPushSupported()) {
      setPushStatusMessage('Push notifications are not supported in this browser.');
      return;
    }

    setPushLoading(true);
    setPushStatusMessage(null);
    try {
      if (pushSubscribed) {
        await disablePush();
        setPushSubscribed(false);
        setPushStatusMessage('Push notifications have been turned off on this device.');
      } else {
        await enablePush();
        setPushSubscribed(true);
        setPushStatusMessage('Push notifications are on. This device will be alerted when a customer submits a booking.');
      }
    } catch (err) {
      console.error('[Hawi Push]', err);
      setPushStatusMessage(err instanceof Error ? err.message : 'Unable to configure push notifications.');
    } finally {
      setPushPermission(isPushSupported() ? Notification.permission : 'unsupported');
      setPushLoading(false);
    }
  };

  const { checkForUpdates, clearPrivateCaches } = usePWA();
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  // Chime + live refresh when a push arrives while the dashboard is open.
  const [soundOn, setSoundOn] = useState(() => isNotificationSoundEnabled());
  useEffect(() => {
    // Browsers only allow sound after the user has interacted with the page.
    const unlock = () => unlockNotificationSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; title?: string; body?: string; tag?: string | null } | null;
      if (data?.type !== 'HAWI_PUSH') return;
      // Customer booking alerts toast here; other alerts arrive through the notifications inbox (below).
      if (!data.tag?.startsWith('booking-')) return;
      if (isNotificationSoundEnabled()) void playNotificationSound();
      showToast(`🔔 ${data.title ?? 'New booking'}${data.body ? ` — ${data.body}` : ''}`);
      void refreshBookings();
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [showToast]);

  // New in-app notifications (stock alerts, completed work, announcements…) pop up with a chime.
  useEffect(() => {
    const onNew = (e: Event) => {
      const n = (e as CustomEvent<StudioNotification>).detail;
      if (!n || n.kind === 'new_booking') return; // customer bookings already alerted above
      if (isNotificationSoundEnabled()) void playNotificationSound();
      showToast(`🔔 ${n.title} — ${n.body}`);
    };
    window.addEventListener(NEW_NOTIFICATION_EVENT, onNew);
    return () => window.removeEventListener(NEW_NOTIFICATION_EVENT, onNew);
  }, [showToast]);

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    setNotificationSoundEnabled(next);
    if (next) void playNotificationSound();
  };

  const handleTestSound = async () => {
    unlockNotificationSound();
    const played = await playNotificationSound();
    if (!played) showToast('⚠️ Your browser blocked the sound. Click anywhere on the page and try again.');
  };

  const handleTestPushNotification = async () => {
    try {
      const delivered = await sendTestPush();
      showToast(`Test notification sent to ${delivered} device${delivered === 1 ? '' : 's'}.`);
    } catch (err) {
      showToast(`⚠️ ${err instanceof Error ? err.message : 'Test notification failed.'}`);
    }
  };

  const handleManualCheckUpdate = async () => {
    setCheckingUpdate(true);
    const res = await checkForUpdates();
    setCheckingUpdate(false);
    if (res.hasNewVersion) {
      showToast('A new update is ready! Refresh the page to apply.');
    } else {
      showToast('Hawi is up to date (App version v1.1.0-pwa).');
    }
  };

  const handleAdminLogout = async () => {
    // Stop new-booking alerts (they include customer names) on this device once signed out.
    await disablePush().catch(() => {});
    await clearPrivateCaches();
    try {
      sessionStorage.clear();
    } catch {}
    logout();
    navigate('/admin');
  };

  const confirmLogout = () => {
    setShowLogoutConfirm(false);
    handleAdminLogout();
  };

  // Status Action Handlers
  const handleConfirm = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    updateBookingStatus(id, 'Confirmed', `Confirmed by ${currentRole}`);
    const target = selectedBooking?.id === id ? selectedBooking : bookings.find((b) => b.id === id);
    if (selectedBooking && selectedBooking.id === id) {
      setSelectedBooking({ ...selectedBooking, status: 'Confirmed' });
    }
    showToast(`Booking ${target?.bookingCode ?? id} marked as Confirmed!`);
    // Offer to tell the client right away, as after a rejection or cancellation.
    if (target) handleOpenTelegramModal({ ...target, status: 'Confirmed' });
  };

  const handleStartReject = (booking: Booking, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setReasonModalTarget({ booking, action: 'Rejected' });
    setSelectedPresetReason(COMMON_REASONS[0]);
    setCustomReasonText('');
  };

  const handleStartCancel = (booking: Booking, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setReasonModalTarget({ booking, action: 'Cancelled' });
    setSelectedPresetReason('Client requested cancellation');
    setCustomReasonText('');
  };

  const handleConfirmReasonAndOpenNotify = () => {
    if (!reasonModalTarget) return;
    const { booking, action } = reasonModalTarget;
    const effectiveReason =
      selectedPresetReason === 'Other reason'
        ? customReasonText.trim() || 'Date unavailable / payment unverified'
        : selectedPresetReason;

    const refund = action === 'Cancelled' ? Math.max(0, Number(refundDraft) || 0) : 0;
    if (refund > (booking.amountReceived ?? 0)) {
      showToast(`⚠️ The refund can't be more than ${formatCurrency(booking.amountReceived ?? 0)} received.`);
      return;
    }
    setRefundDraft('');

    // Update status and save reason
    const updated = updateBooking(booking.id, {
      status: action,
      refundAmount: refund || undefined,
      rejectionReason: action === 'Rejected' ? effectiveReason : undefined,
      cancellationReason: action === 'Cancelled' ? effectiveReason : undefined,
      notificationStatus: { notified: false },
      adminNotes: booking.adminNotes ? `${booking.adminNotes} · ${action}: ${effectiveReason}` : `${action}: ${effectiveReason}`
    });

    const updatedBooking = updated.find((b) => b.id === booking.id) || {
      ...booking,
      status: action,
      rejectionReason: effectiveReason,
      notificationStatus: { notified: false }
    };

    if (selectedBooking && selectedBooking.id === booking.id) {
      setSelectedBooking(updatedBooking);
    }


    setReasonModalTarget(null);
    showToast(`Booking ${booking.bookingCode} marked as ${action}.`);

    // Open Telegram Notification review modal immediately
    handleOpenTelegramModal(updatedBooking, effectiveReason);
  };

  const handleOpenTelegramModal = (booking: Booking, explicitReason?: string) => {
    const lang = booking.clientLanguage || 'en';
    const template = TELEGRAM_TEMPLATES[lang] || TELEGRAM_TEMPLATES.en;
    const reason = explicitReason || booking.rejectionReason || booking.cancellationReason || 'Requested slot unavailable / payment unverified';
    const formatted = booking.status === 'Confirmed'
      ? formatConfirmedMessage(lang, booking)
      : formatTelegramMessage(template, booking, reason);

    setTelegramModalBooking(booking);
    setEditableTelegramMsg(formatted);
  };

  const handleSendTelegram = () => {
    if (!telegramModalBooking) return;
    const tgUser = telegramModalBooking.telegramUsername;
    if (tgUser) {
      const url = buildTelegramUrl(tgUser, editableTelegramMsg);
      window.open(url, '_blank');
    }

    // Mark as notified in storage
    markBookingNotified(telegramModalBooking.id, currentRole, 'telegram');
    if (selectedBooking && selectedBooking.id === telegramModalBooking.id) {
      setSelectedBooking({
        ...selectedBooking,
        notificationStatus: {
          notified: true,
          notifiedAt: new Date().toISOString(),
          notifiedBy: currentRole,
          method: 'telegram'
        }
      });
    }

    showToast(`Client ${telegramModalBooking.fullName} marked as Notified!`);
    setTelegramModalBooking(null);
  };

  const handleCopyTelegramMsg = () => {
    if (!telegramModalBooking) return;
    navigator.clipboard.writeText(editableTelegramMsg);
    setCopiedMsg(true);
    markBookingNotified(telegramModalBooking.id, currentRole, 'copied');
    showToast('Message copied to clipboard and marked as notified.');
    setTimeout(() => setCopiedMsg(false), 2500);
  };

  const handleCallPhoneOnlyClient = () => {
    if (!telegramModalBooking) return;
    window.location.href = `tel:${telegramModalBooking.phone}`;
    markBookingNotified(telegramModalBooking.id, currentRole, 'phone_call');
    showToast(`Calling client ${telegramModalBooking.phone}. Marked as notified.`);
  };

  const handleComplete = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    updateBookingStatus(id, 'Completed', 'Event successfully finished & media delivered');
    if (selectedBooking && selectedBooking.id === id) {
      setSelectedBooking({ ...selectedBooking, status: 'Completed' });
    }
    showToast(`Booking ${id} marked as Completed!`);
  };

  const handleDelete = (id: string, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (confirm('Permanently delete this booking record?')) {
      deleteBooking(id);
      if (selectedBooking && selectedBooking.id === id) {
        setSelectedBooking(null);
      }
      showToast('Booking record removed.');
    }
  };

  const handleSaveAdminNote = (id: string) => {
    if (!adminNoteInput.trim()) return;
    updateBookingStatus(
      id,
      selectedBooking ? selectedBooking.status : 'Pending',
      adminNoteInput.trim()
    );
    if (selectedBooking && selectedBooking.id === id) {
      setSelectedBooking({ ...selectedBooking, adminNotes: adminNoteInput.trim() });
    }
    setAdminNoteInput('');
    showToast('Internal note saved.');
  };

  // KPI Calculations
  const pendingCount = bookings.filter((b) => b.status === 'Pending').length;
  const confirmedCount = bookings.filter((b) => b.status === 'Confirmed').length;
  const completedCount = bookings.filter((b) => b.status === 'Completed').length;
  const rejectedCount = bookings.filter((b) => b.status === 'Rejected').length;
  const cancelledCount = bookings.filter((b) => b.status === 'Cancelled').length;
  const expiredCount = bookings.filter((b) => b.status === 'Expired').length;

  const notNotifiedCount = bookings.filter(
    (b) =>
      ['Rejected', 'Cancelled', 'Expired'].includes(b.status) &&
      !b.notificationStatus?.notified
  ).length;

  const packagesTrashCount = managedPackages.filter((p) => p.deletedAt).length;
  const galleryTrashCount = managedGallery.filter((g) => g.deletedAt).length;

  // Monthly income estimate (Confirmed + Completed)
  // Team & salaries on the dashboard (owner): from My Employees' records.
  const [teamStats, setTeamStats] = useState<null | {
    activeEmployees: number; pendingInvitations: number; monthExpected: number; monthPaid: number; outstandingAllMonths: number;
  }>(null);
  useEffect(() => {
    if (user?.role !== 'Studio Owner') return;
    const fetchTeam = () => employeesApi.stats().then(setTeamStats).catch(() => setTeamStats(null));
    void fetchTeam();
    window.addEventListener(DATA_CHANGED_EVENT, fetchTeam);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, fetchTeam);
  }, [user?.role]);

  // Revenue received this month: the same figure as Finance (verified payments − refunds, Addis time).
  const [monthlyIncome, setMonthlyIncome] = useState<number | null>(null);
  useEffect(() => {
    if (user?.role !== 'Studio Owner') return;
    const fetchIncome = () =>
      apiRequest<{ periods: { month: { total: number } } }>('/api/admin/finance')
        .then((d) => setMonthlyIncome(d.periods.month.total))
        .catch(() => setMonthlyIncome(null));
    void fetchIncome();
    window.addEventListener(DATA_CHANGED_EVENT, fetchIncome);
    return () => window.removeEventListener(DATA_CHANGED_EVENT, fetchIncome);
  }, [user?.role]);

  // Upcoming confirmed events
  const upcomingEvents = useMemo(() => {
    return bookings
      .filter((b) => b.status === 'Confirmed')
      .sort((a, b) => new Date(a.eventDate).getTime() - new Date(b.eventDate).getTime());
  }, [bookings]);

  // Filtered Bookings for Table & List
  const filteredBookings = useMemo(() => {
    return bookings.filter((b) => {
      let matchesStatus = true;
      if (statusFilter === 'Not notified') {
        matchesStatus =
          ['Rejected', 'Cancelled', 'Expired'].includes(b.status) &&
          !b.notificationStatus?.notified;
      } else if (statusFilter !== 'All') {
        matchesStatus = b.status === statusFilter;
      }

      const q = searchQuery.toLowerCase().trim();
      if (!q) return matchesStatus;

      const matchesSearch =
        b.fullName.toLowerCase().includes(q) ||
        b.phone.toLowerCase().includes(q) ||
        b.bookingCode.toLowerCase().includes(q) ||
        b.packageName.toLowerCase().includes(q) ||
        (b.telegramUsername && b.telegramUsername.toLowerCase().includes(q));

      return matchesStatus && matchesSearch;
    });
  }, [bookings, statusFilter, searchQuery]);

  // Sidebar: one list per role.
  //   Receptionist: Dashboard · Customers · Bookings · Calendar · Payments · My Stock · Notifications · My Salary
  //   Owner: everything, including Assignments, Finance & Reports, My Employees and Settings.
  const bookingsBadge = pendingCount > 0 ? pendingCount : notNotifiedCount > 0 ? `${notNotifiedCount} unnotified` : undefined;
  const notificationsItem = { id: 'Notifications' as NavTab, label: 'Notifications', icon: Bell, badge: unreadNotifications > 0 ? unreadNotifications : undefined };
  const activityLogItem = { id: 'Activity Log' as NavTab, label: t('admin.nav.activityLog'), icon: History, badge: activityLogs.length > 0 ? activityLogs.length : undefined };
  const sidebarItems: Array<{ id: NavTab; label: string; icon: React.ElementType; badge?: number | string }> = isOwner
    ? [
        { id: 'Dashboard', label: t('admin.nav.dashboard'), icon: LayoutDashboard },
        { id: 'Bookings', label: t('admin.nav.bookings'), icon: FileText, badge: bookingsBadge },
        { id: 'Calendar', label: 'Calendar', icon: CalendarIcon },
        { id: 'Customers', label: t('admin.nav.customers'), icon: Users },
        { id: 'Assignments', label: 'Assignments', icon: ClipboardList },
        { id: 'Finance', label: 'Finance & Reports', icon: Banknote },
        { id: 'Packages', label: t('admin.nav.packages'), icon: Package, badge: packagesTrashCount > 0 ? `${packagesTrashCount} in trash` : undefined },
        { id: 'Gallery', label: t('admin.nav.gallery'), icon: ImageIcon, badge: galleryTrashCount > 0 ? `${galleryTrashCount} in trash` : undefined },
        { id: 'My Employees', label: t('admin.nav.employees'), icon: UserCog },
        { id: 'Stock Management', label: 'Stock Management', icon: Boxes },
        notificationsItem,
        activityLogItem,
        { id: 'Settings', label: t('admin.nav.settings'), icon: Settings }
      ]
    : [
        { id: 'Dashboard', label: t('admin.nav.dashboard'), icon: LayoutDashboard },
        { id: 'Customers', label: t('admin.nav.customers'), icon: Users },
        { id: 'Bookings', label: t('admin.nav.bookings'), icon: FileText, badge: bookingsBadge },
        { id: 'Calendar', label: 'Calendar', icon: CalendarIcon },
        { id: 'Payments', label: 'Payments', icon: Banknote },
        { id: 'My Stock', label: 'My Stock', icon: Boxes },
        notificationsItem,
        { id: 'My Salary', label: 'My Salary', icon: Wallet },
        { id: 'Settings', label: t('admin.nav.settings'), icon: Settings }
      ];

  // Phones: bottom bar with the pages each role opens most; everything else is under "More".
  const mobileTabs: Array<MobileTab<NavTab>> = [
    { id: 'Dashboard', label: t('admin.nav.dashboard'), icon: LayoutDashboard },
    { id: 'Bookings', label: t('admin.nav.bookings'), icon: FileText, badge: pendingCount > 0 ? pendingCount : undefined },
    isOwner ? { id: 'Calendar', label: 'Calendar', icon: CalendarIcon } : { id: 'Customers', label: t('admin.nav.customers'), icon: Users },
    { id: 'Notifications', label: 'Alerts', icon: Bell, badge: unreadNotifications > 0 ? unreadNotifications : undefined }
  ];

  // Notification about a booking → open that booking (loading the list again if it is new).
  const openBookingById = useCallback(
    async (id: string) => {
      let found = getBookings().find((b) => b.id === id);
      if (!found) {
        await refreshBookings();
        found = getBookings().find((b) => b.id === id);
      }
      if (found) setSelectedBooking(found);
      else showToast('That booking is no longer available.');
    },
    [showToast]
  );
  const openNotification = async (n: StudioNotification) => {
    if (!n.readAt) {
      await notificationsApi.read(n.id).catch(() => undefined);
      announceUnreadChanged();
    }
    if (n.bookingId) void openBookingById(n.bookingId);
    else setActiveTab('Notifications');
  };

  const getStatusLabel = (st: string) => {
    switch (st) {
      case 'Pending': return t('status.pending');
      case 'Confirmed': return t('status.confirmed');
      case 'Completed': return t('status.completed');
      case 'Rejected': return t('status.rejected');
      case 'Cancelled': return t('status.cancelled');
      case 'Expired': return t('status.expired');
      default: return st;
    }
  };

  const getFilterLabel = (st: string) => {
    switch (st) {
      case 'All': return t('admin.table.filterAll');
      case 'Pending': return t('admin.table.filterPending');
      case 'Confirmed': return t('admin.table.filterConfirmed');
      case 'Completed': return t('admin.table.filterCompleted');
      case 'Rejected': return t('admin.table.filterRejected');
      case 'Cancelled': return t('admin.table.filterCancelled');
      case 'Expired': return t('admin.table.filterExpired');
      case 'Not notified': return 'Not notified';
      default: return st;
    }
  };

  const getReasonLabel = (reason: string) => {
    switch (reason) {
      case 'Payment not received': return t('admin.rejectModal.reasons.paymentNotReceived');
      case 'Wrong amount': return t('admin.rejectModal.reasons.wrongAmount');
      case 'Date unavailable': return t('admin.rejectModal.reasons.dateUnavailable');
      case 'Duplicate submission': return t('admin.rejectModal.reasons.duplicate');
      case 'Client requested cancellation': return t('admin.rejectModal.reasons.clientCancelled');
      case 'Other reason': return t('admin.rejectModal.reasons.other');
      default: return reason;
    }
  };

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)] flex flex-col md:flex-row transition-colors duration-200">
      {/* Toast Notification with Undo */}
      {toast && (
        <div className="fixed top-5 right-5 z-50 bg-[var(--surface)] text-[var(--text)] border-2 border-[var(--gold)] px-4 py-3 rounded-2xl shadow-2xl text-xs font-semibold flex items-center gap-3 animate-in fade-in slide-in-from-top-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--gold)] shrink-0" />
          <span>{toast.message}</span>
          {toast.undoAction && (
            <button
              type="button"
              onClick={() => {
                toast.undoAction?.();
                setToast(null);
              }}
              className="px-2.5 py-1 rounded-lg text-xs font-bold bg-[var(--gold)] text-[#141008] hover:brightness-105 ml-2 shrink-0 flex items-center gap-1 shadow-sm transition-all"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t('admin.actions.undo')}</span>
            </button>
          )}
        </div>
      )}

      {/* LOGOUT CONFIRMATION MODAL */}
      {showLogoutConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="logout-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 animate-in fade-in"
          onClick={() => setShowLogoutConfirm(false)}
        >
          <div
            className="relative w-full max-w-md bg-[var(--surface)] border border-[var(--border)] rounded-2xl shadow-2xl p-6 animate-in zoom-in-95 slide-in-from-bottom-4"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-full bg-red-500/10 flex items-center justify-center">
                <LogOut className="w-6 h-6 text-red-500" />
              </div>
              <div>
                <h3 id="logout-title" className="font-serif text-xl font-bold text-[var(--text)]">
                  Logout Confirmation
                </h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Are you sure you want to sign out?
                </p>
              </div>
            </div>

            {/* Message */}
            <div className="mb-6 p-4 bg-[var(--card-subtle)] border border-[var(--border)] rounded-xl">
              <p className="text-sm text-[var(--text)] leading-relaxed">
                You will be logged out of the admin dashboard and redirected to the login page.
                {user && (
                  <span className="block mt-2 text-xs text-[var(--text-muted)]">
                    Logged in as: <strong>{user.username}</strong> ({user.role})
                  </span>
                )}
              </p>
            </div>

            {/* Actions */}
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowLogoutConfirm(false)}
                className="flex-1 px-4 py-2.5 rounded-xl border border-[var(--border)] text-sm font-semibold text-[var(--text)] hover:bg-[var(--card-subtle)] transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmLogout}
                className="flex-1 px-4 py-2.5 rounded-xl text-sm font-bold text-white bg-red-500 hover:bg-red-600 shadow-lg transition-all active:scale-95"
              >
                Yes, Logout
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Top Header */}
      <div className="md:hidden flex items-center justify-between p-4 bg-[var(--surface)] border-b border-[var(--border)]">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-full bg-[var(--card-subtle)] border border-[var(--gold)] flex items-center justify-center text-[var(--gold)]">
            <span className="font-serif font-bold leading-none text-base text-[var(--gold)]">H</span>
          </div>
          <div>
            <span className="font-serif text-lg font-bold text-[var(--text)]">Hawi Admin</span>
            <span className="text-[10px] text-[var(--gold-text)] block font-semibold uppercase tracking-wider">
              {currentRole}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <ThemeToggle />
          <button
            onClick={() => setMobileSidebarOpen(!mobileSidebarOpen)}
            className="p-2 rounded-lg bg-[var(--card-subtle)] text-[var(--text)] border border-[var(--border)]"
            aria-label="Toggle menu"
          >
            {mobileSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* LEFT SIDEBAR - Sticky on desktop, overlay on mobile */}
      <aside
        className={`${
          mobileSidebarOpen ? 'fixed' : 'hidden'
        } md:flex md:sticky top-0 left-0 w-full md:w-64 h-screen bg-[var(--surface)] border-r border-[var(--border)] flex-shrink-0 flex flex-col z-50 md:z-40 transition-colors duration-200 pb-[calc(3.75rem+env(safe-area-inset-bottom))] md:pb-0`}
      >
        <div className="flex-1 flex flex-col overflow-y-auto">
          {/* Studio Brand Header */}
          <div className="p-6 border-b border-[var(--border)] flex-shrink-0">
            <Link to="/" className="flex items-center gap-3 group">
              <div className="w-10 h-10 rounded-full bg-[var(--card-subtle)] border border-[var(--gold)] flex items-center justify-center text-[var(--gold)] shadow-sm">
                <span className="font-serif font-bold leading-none text-lg text-[var(--gold)]">H</span>
              </div>
              <div>
                <span className="font-serif text-xl font-bold tracking-tight text-[var(--text)] block leading-none">
                  Hawi Admin
                </span>
                <span className="text-[10px] tracking-[0.2em] uppercase font-bold text-[var(--gold-text)] block mt-1">
                  Pictures & Bridal Zone
                </span>
              </div>
            </Link>
          </div>

          {/* Navigation Links */}
          <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileSidebarOpen(false);
                  }}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all ${
                    isActive
                      ? 'bg-[var(--card-subtle)] text-[var(--gold)] border border-[var(--gold)]/30 shadow-sm'
                      : 'text-[var(--text-muted)] hover:bg-[var(--card-subtle)] hover:text-[var(--text)]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon
                      className={`w-4 h-4 ${
                        isActive ? 'text-[var(--gold)]' : 'text-[var(--text-muted)]'
                      }`}
                    />
                    <span>{item.label}</span>
                  </div>

                  {item.badge !== undefined && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        isActive
                          ? 'bg-[var(--gold)] text-[#141008]'
                          : typeof item.badge === 'string' && item.badge.includes('unnotified')
                          ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                          : typeof item.badge === 'string' && item.badge.includes('trash')
                          ? 'bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20'
                          : 'bg-[var(--gold)]/20 text-[var(--gold-text)] border border-[var(--gold)]/30'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* Sidebar Footer - Role Switcher, Profile & Logout */}
        <div className="flex-shrink-0 p-4 border-t border-[var(--border)] space-y-2 bg-[var(--surface)]">
          {/* Profile Info */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('Profile');
              setMobileSidebarOpen(false);
            }}
            title="Profile & Password"
            className={`w-full text-left flex items-center gap-3 p-3 rounded-xl bg-[var(--card-subtle)] border transition-colors ${activeTab === 'Profile' ? 'border-[var(--gold)]/50' : 'border-[var(--border)] hover:border-[var(--gold)]/40'}`}
          >
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[var(--gold)] to-[var(--gold-dark)] flex items-center justify-center text-white font-bold text-sm">
              {isOwner ? 'SO' : 'RC'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-[var(--text)] truncate">
                {user?.name ?? currentRole}
              </div>
              <div className="text-[10px] text-[var(--text-muted)] truncate">
                {currentRole} · Profile & Password
              </div>
            </div>
          </button>

          {/* Logout Button */}
          <button
            onClick={() => setShowLogoutConfirm(true)}
            className="w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/20 border border-red-500/30 transition-all"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* MAIN CONTENT AREA */}
      <main className="flex-1 bg-[var(--bg)] overflow-y-auto min-h-screen transition-colors duration-200 pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
        
        {/* ==================== UNIVERSAL COMPACT HEADER ==================== */}
        <div className="bg-[var(--surface)] border-b border-[var(--border)]">
          <div className="flex items-center justify-between gap-4 px-4 sm:px-6 lg:px-8 py-4">
            {/* Left: Title & Status */}
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="relative flex-shrink-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[var(--gold)] to-[#AA771C] flex items-center justify-center shadow-md">
                  <Crown className="w-5 h-5 text-white" />
                </div>
                <div className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-[var(--surface)]">
                  <div className="w-1.5 h-1.5 rounded-full bg-white m-0.5 animate-pulse" />
                </div>
              </div>
              
              <div className="min-w-0 flex-1">
                <h1 className="font-serif text-lg sm:text-xl font-bold text-[var(--text)] truncate">
                  {activeTab === 'Dashboard' ? 'Studio Dashboard' : activeTab}
                </h1>
                <div className="flex items-center gap-2 mt-0.5">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--gold)]/10 border border-[var(--gold)]/30">
                    <Shield className="w-2.5 h-2.5 text-[var(--gold)]" />
                    <span className="text-[10px] font-bold text-[var(--gold)] uppercase tracking-wide">
                      {currentRole}
                    </span>
                  </span>
                  {pendingCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/30">
                      <Clock className="w-2.5 h-2.5 text-amber-600" />
                      <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-400">
                        {pendingCount}
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-2 flex-shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('Notifications')}
                className="relative p-2 rounded-xl border border-[var(--border)] text-[var(--text)] hover:bg-[var(--card-subtle)]"
                aria-label={`Notifications, ${unreadNotifications} unread`}
                title="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-[var(--gold)] text-black text-[9px] font-bold flex items-center justify-center">{unreadNotifications}</span>
                )}
              </button>
              {/* On phones these two are already in the top bar */}
              <div className="hidden md:flex items-center gap-2">
                <LanguageSwitcher />
                <ThemeToggle />
              </div>

              {/* Profile Menu Dropdown - Desktop only */}
              <div className="hidden md:block relative">
                <button
                  type="button"
                  onClick={() => setShowProfileMenu(!showProfileMenu)}
                  title={user?.name}
                  className="w-9 h-9 rounded-full bg-gradient-to-br from-[var(--gold)] to-[#AA771C] flex items-center justify-center text-white font-bold text-sm hover:shadow-lg hover:shadow-[var(--gold)]/20 transition-all border-2 border-[var(--surface)]"
                >
                  {user?.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'U'}
                </button>

                {/* Dropdown Menu */}
                {showProfileMenu && (
                  <>
                    {/* Backdrop */}
                    <div 
                      className="fixed inset-0 z-40" 
                      onClick={() => setShowProfileMenu(false)}
                    />
                    
                    {/* Menu */}
                    <div className="absolute right-0 top-full mt-2 w-56 bg-[var(--surface)] border border-[var(--border)] rounded-xl shadow-lg z-50 overflow-hidden">
                      {/* User Info Header */}
                      <div className="px-4 py-3 border-b border-[var(--border)] bg-[var(--card-subtle)]">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[var(--gold)] to-[#AA771C] flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
                            {user?.name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || 'U'}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-[var(--text)] truncate">{user?.name}</div>
                            <div className="text-[10px] text-[var(--text-muted)] truncate">{currentRole}</div>
                          </div>
                        </div>
                      </div>

                      {/* Menu Items */}
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveTab('Settings');
                            setSettingsTab('profile');
                            setShowProfileMenu(false);
                          }}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-[var(--text)] hover:bg-[var(--card-subtle)] transition-colors"
                        >
                          <UserCog className="w-4 h-4 text-[var(--text-muted)]" />
                          <span>My Profile</span>
                        </button>

                        <div className="my-1 border-t border-[var(--border)]" />

                        <button
                          type="button"
                          onClick={() => {
                            setShowProfileMenu(false);
                            logout();
                          }}
                          className="w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                        >
                          <LogOut className="w-4 h-4" />
                          <span>Logout</span>
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Content wrapper with padding */}
        <div className="p-4 sm:p-6 lg:p-8">

        {/* ==================== 1. DASHBOARD VIEW ==================== */}
        {activeTab === 'Dashboard' && !isOwner && (
          <DeskDashboard
            name={user?.name ?? 'Receptionist'}
            onNavigate={(tab) => setActiveTab(tab)}
            onOpenBooking={(id) => void openBookingById(id)}
            onOpenNotification={openNotification}
            onToast={(m) => showToast(m)}
          />
        )}

        {activeTab === 'Dashboard' && isOwner && (
          <div className="max-w-7xl mx-auto space-y-8">
            {/* CARDS ROW */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
              {/* Card 1: Pending Bookings */}
              <div
                onClick={() => {
                  setActiveTab('Bookings');
                  setStatusFilter('Pending');
                }}
                className="group p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm hover:border-[var(--gold)] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t('admin.metrics.pendingTitle')}
                  </span>
                  <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  </div>
                </div>

                <div className="mt-4">
                  <div className="font-serif text-3xl sm:text-4xl font-bold text-[var(--text)] tabular-nums">
                    {pendingCount}
                  </div>
                  <div className="text-xs text-amber-700 dark:text-amber-400 font-medium mt-1">
                    {t('admin.metrics.pendingSub')}
                  </div>
                </div>
              </div>

              {/* Card 2: Upcoming Events */}
              <div
                onClick={() => {
                  setActiveTab('Bookings');
                  setStatusFilter('Confirmed');
                }}
                className="group p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm hover:border-[var(--gold)] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t('admin.metrics.upcomingTitle')}
                  </span>
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <CalendarIcon className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                  </div>
                </div>

                <div className="mt-4">
                  <div className="font-serif text-3xl sm:text-4xl font-bold text-[var(--text)] tabular-nums">
                    {upcomingEvents.length}
                  </div>
                  <div className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-1">
                    {t('admin.metrics.upcomingSub')}
                  </div>
                </div>
              </div>

              {/* Card 3: Unnotified Clients */}
              <div
                onClick={() => {
                  setActiveTab('Bookings');
                  setStatusFilter('Not notified');
                }}
                className="group p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm hover:border-[var(--gold)] hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    Unnotified Clients
                  </span>
                  <div className="w-10 h-10 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20 flex items-center justify-center group-hover:scale-105 transition-transform">
                    <Send className="w-5 h-5 text-red-500" />
                  </div>
                </div>

                <div className="mt-4">
                  <div className="font-serif text-3xl sm:text-4xl font-bold text-red-600 dark:text-red-400 tabular-nums">
                    {notNotifiedCount}
                  </div>
                  <div className="text-xs text-red-600/80 font-medium mt-1">
                    {notNotifiedCount === 0 ? 'All rejected/expired notified' : `${notNotifiedCount} pending Telegram dispatch`}
                  </div>
                </div>
              </div>

              {/* Card 4: Monthly Income */}
              <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    {t('admin.metrics.incomeTitle')}
                  </span>
                  <div className="w-10 h-10 rounded-xl bg-[var(--gold)]/10 text-[var(--gold)] border border-[var(--gold)]/20 flex items-center justify-center">
                    <Coins className="w-5 h-5 text-[var(--gold)]" />
                  </div>
                </div>

                <div className="mt-4">
                  <div className="font-serif text-2xl sm:text-3xl font-bold text-[var(--gold-text)] tabular-nums">
                    {monthlyIncome === null ? '—' : formatCurrency(monthlyIncome)}
                  </div>
                  <div className="text-xs text-[var(--text-muted)] mt-1">
                    {t('admin.metrics.incomeSub')}
                  </div>
                </div>
              </div>
            </div>

            {/* TEAM & SALARIES (owner) */}
            {user?.role === 'Studio Owner' && teamStats && (
              <div className="p-4 sm:p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
                    <UserCog className="w-4 h-4 text-[var(--gold)]" /> Team &amp; salaries
                  </h3>
                  <button type="button" onClick={() => setActiveTab('My Employees')} className="text-xs font-semibold text-[var(--gold-text)] hover:underline">
                    Open My Employees →
                  </button>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                  {([
                    ['Active employees', String(teamStats.activeEmployees)],
                    ['Salary expense this month', formatCurrency(teamStats.monthExpected)],
                    ['Salaries paid this month', formatCurrency(teamStats.monthPaid)],
                    ['Outstanding salaries (all months)', formatCurrency(teamStats.outstandingAllMonths)],
                    ['Pending invitations', String(teamStats.pendingInvitations)]
                  ] as const).map(([label, value]) => (
                    <div key={label} className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] min-w-0">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">{label}</div>
                      <div className="mt-1 text-base sm:text-lg font-bold text-[var(--text)] tabular-nums truncate">{value}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* RECENT BOOKINGS TABLE */}
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--card)] shadow-sm overflow-hidden">
              <div className="p-5 border-b border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center justify-between w-full sm:w-auto gap-3">
                  <div>
                    <h2 className="font-serif text-xl font-bold text-[var(--text)]">
                      {t('admin.table.title')}
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      {t('admin.table.subtitle')}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        if (!filteredBookings.length) return;
                        
                        const { exportTableToPDF } = await import('@/lib/pdf-export');
                        const pdfData = filteredBookings.map(b => ({
                          code: b.bookingCode || '—',
                          customer: b.fullName,
                          phone: b.phone,
                          package: b.packageName,
                          eventDate: formatDate(b.eventDate),
                          city: b.city || '—',
                          time: b.timeOfDay || '—',
                          status: b.status
                        }));
                        
                        exportTableToPDF({
                          title: 'Bookings List',
                          subtitle: statusFilter === 'All' ? 'All bookings' : `${statusFilter} bookings`,
                          columns: [
                            { header: 'Code', key: 'code', width: 25 },
                            { header: 'Customer', key: 'customer', width: 40 },
                            { header: 'Phone', key: 'phone', width: 30 },
                            { header: 'Package', key: 'package', width: 40 },
                            { header: 'Event Date', key: 'eventDate', width: 30 },
                            { header: 'City', key: 'city', width: 25 },
                            { header: 'Time', key: 'time', width: 20 },
                            { header: 'Status', key: 'status', width: 20 }
                          ],
                          data: pdfData,
                          filename: `hawi_bookings_${new Date().toISOString().slice(0, 10)}.pdf`,
                          orientation: 'landscape',
                          footerText: 'Bookings Management'
                        });
                      }}
                      disabled={!filteredBookings.length}
                      className="px-3 py-1.5 rounded-xl bg-[var(--card-subtle)] hover:bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)] border border-[var(--border)] text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Save PDF</span>
                    </button>
                    <a
                      href="/api/admin/reports?export=excel"
                      download
                      className="px-3 py-1.5 rounded-xl bg-[var(--card-subtle)] hover:bg-[var(--surface)] text-[var(--gold)] border border-[var(--gold)]/30 text-xs font-bold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer shrink-0"
                      title="Export all reservations to Excel / CSV"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Export Excel</span>
                    </a>
                  </div>
                </div>

                {/* Filter tabs */}
                <div className="flex items-center gap-1 p-1 bg-[var(--card-subtle)] border border-[var(--border)] rounded-xl overflow-x-auto">
                  {(['All', 'Pending', 'Confirmed', 'Completed', 'Rejected', 'Cancelled', 'Expired', 'Not notified'] as const).map((status) => {
                    const active = statusFilter === status;
                    return (
                      <button
                        key={status}
                        onClick={() => setStatusFilter(status)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                          active
                            ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm border border-[var(--border)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {getFilterLabel(status)}
                        {status === 'Not notified' && notNotifiedCount > 0 && (
                          <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] bg-red-500 text-white font-bold">
                            {notNotifiedCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider border-b border-[var(--border)]">
                    <tr>
                      <th className="py-3.5 px-4 font-semibold">{t('admin.table.colClient')}</th>
                      <th className="py-3.5 px-4 font-semibold">{t('admin.table.colPackage')}</th>
                      <th className="py-3.5 px-4 font-semibold">{t('admin.table.colEvent')}</th>
                      <th className="py-3.5 px-4 font-semibold">Assigned Crew</th>
                      <th className="py-3.5 px-4 font-semibold">{t('admin.table.colStatus')}</th>
                      <th className="py-3.5 px-4 font-semibold text-right">{t('admin.table.colActions')}</th>
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-[var(--border)]">
                    {filteredBookings.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-12 text-center text-[var(--text-muted)]">
                          {t('admin.table.emptyState')}
                        </td>
                      </tr>
                    ) : (
                      filteredBookings.map((b) => {
                        const isPending = b.status === 'Pending';
                        const isConfirmed = b.status === 'Confirmed';
                        const isRejected = b.status === 'Rejected';
                        const isCancelled = b.status === 'Cancelled';
                        const isExpired = b.status === 'Expired';
                        const isInactive = isRejected || isCancelled || isExpired;
                        const isNotified = b.notificationStatus?.notified;

                        return (
                          <tr
                            key={b.id}
                            onClick={() => setSelectedBooking(b)}
                            className="hover:bg-[var(--card-subtle)] transition-colors cursor-pointer group"
                          >
                            {/* Client & Phone / Telegram */}
                            <td className="py-4 px-4">
                              <div className="font-semibold text-sm text-[var(--text)]">
                                {b.fullName}
                              </div>
                              <div className="flex items-center gap-2 mt-0.5">
                                <a
                                  href={`tel:${b.phone}`}
                                  onClick={(e) => e.stopPropagation()}
                                  className="font-mono text-xs text-[var(--gold-text)] hover:underline flex items-center gap-1"
                                >
                                  <Phone className="w-3 h-3 text-[var(--gold)]" />
                                  <span>{b.phone}</span>
                                </a>
                                {b.telegramUsername && (
                                  <span className="font-mono text-[11px] text-sky-500 flex items-center gap-0.5">
                                    <Send className="w-2.5 h-2.5" />
                                    <span>@{b.telegramUsername}</span>
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Package */}
                            <td className="py-4 px-4">
                              <div className="font-medium text-[var(--text)]">{b.packageName}</div>
                              <div className="text-[11px] font-mono text-[var(--gold-text)] mt-0.5">
                                {b.packagePrice}
                              </div>
                            </td>

                            {/* Event Date & Time */}
                            <td className="py-4 px-4">
                              <div className="font-mono font-bold text-[var(--text)]" suppressHydrationWarning>
                                {formatDate(b.eventDate)}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)] mt-0.5">{b.timeOfDay}</div>
                            </td>

                            {/* Crew */}
                            <td className="py-4 px-4">
                              {b.assignedStaff && b.assignedStaff.length > 0 ? (
                                <div className="flex flex-wrap gap-1">
                                  {b.assignedStaff.map((s, idx) => (
                                    <span key={idx} className="px-1.5 py-0.5 rounded bg-[var(--card-subtle)] text-[10px] font-semibold border border-[var(--border)]">
                                      {s.split(' ')[0]}
                                    </span>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-[11px] text-[var(--text-muted)] italic">Unassigned</span>
                              )}
                            </td>

                            {/* Status & Notification Badge */}
                            <td className="py-4 px-4 space-y-1">
                              <div>
                                <span
                                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                                    isConfirmed
                                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30'
                                      : isPending
                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30'
                                      : isRejected
                                      ? 'bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/30'
                                      : isCancelled
                                      ? 'bg-zinc-500/10 text-zinc-700 dark:text-zinc-400 border-zinc-500/30'
                                      : isExpired
                                      ? 'bg-purple-500/10 text-purple-700 dark:text-purple-400 border-purple-500/30'
                                      : 'bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/30'
                                  }`}
                                >
                                  {getStatusLabel(b.status)}
                                </span>
                              </div>

                              {/* Notification Tracking Badge for Inactive */}
                              {isInactive && (
                                <div>
                                  {isNotified ? (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                                      <CheckCircle2 className="w-3 h-3" />
                                      <span>Notified</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-500">
                                      <AlertTriangle className="w-3 h-3" />
                                      <span>Client not notified</span>
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* Actions */}
                            <td className="py-4 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                              <div className="flex items-center justify-end gap-1.5">
                                {isPending && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={(e) => handleConfirm(b.id, e)}
                                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm flex items-center gap-1"
                                      title={t('admin.actions.confirm')}
                                    >
                                      <Check className="w-3 h-3" />
                                      <span>{t('admin.actions.confirm')}</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={(e) => handleStartReject(b, e)}
                                      className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-red-600 bg-[var(--card-subtle)] border border-red-500/30 hover:bg-red-500/10 flex items-center gap-1"
                                      title={t('admin.actions.reject')}
                                    >
                                      <X className="w-3 h-3" />
                                      <span>{t('admin.actions.reject')}</span>
                                    </button>
                                  </>
                                )}

                                {isInactive && !isNotified && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenTelegramModal(b)}
                                    className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-sky-500 text-white hover:bg-sky-600 shadow-sm flex items-center gap-1"
                                    title={t('admin.actions.sendTelegram')}
                                  >
                                    <Send className="w-3 h-3" />
                                    <span>{t('admin.actions.sendTelegram')}</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => setSelectedBooking(b)}
                                  className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg hover:bg-[var(--card-subtle)]"
                                  title="View details"
                                >
                                  <Eye className="w-4 h-4" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==================== 2. BOOKINGS FULL QUEUE VIEW ==================== */}
        {activeTab === 'Bookings' && (
          <div className="space-y-6 max-w-7xl mx-auto">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[var(--border)]">
              <div>
                <h1 className="font-serif text-2xl sm:text-3xl font-bold text-[var(--text)]">
                  {t('admin.nav.bookings')}
                </h1>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  {t('admin.table.subtitle')}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="relative w-full sm:w-72">
                  <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    placeholder={t('admin.table.searchPlaceholder')}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]"
                  />
                </div>

                {/* New Booking Button */}
                {user?.role !== 'Staff' && (
                  <button
                    type="button"
                    onClick={() => setShowBookingForm(true)}
                    title="Register a booking for a walk-in or phone client"
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-[var(--gold)] to-[#AA771C] hover:shadow-lg hover:shadow-[var(--gold)]/20 transition-all whitespace-nowrap"
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Booking</span>
                  </button>
                )}
              </div>
            </div>

            {/* Status Tabs */}
            <div className="flex items-center gap-1.5 p-1 bg-[var(--card-subtle)] border border-[var(--border)] rounded-xl overflow-x-auto max-w-fit">
              {(['All', 'Pending', 'Confirmed', 'Completed', 'Rejected', 'Cancelled', 'Expired', 'Not notified'] as const).map((st) => (
                <button
                  key={st}
                  onClick={() => setStatusFilter(st)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors ${
                    statusFilter === st
                      ? 'bg-[var(--surface)] text-[var(--gold)] shadow-xs border border-[var(--border)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {getFilterLabel(st)}
                  {st === 'Not notified' && notNotifiedCount > 0 && (
                    <span className="ml-1.5 px-1.5 py-0.2 rounded-full text-[10px] bg-red-500 text-white font-bold">
                      {notNotifiedCount}
                    </span>
                  )}
                </button>
              ))}
            </div>

            {/* Bookings Card Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredBookings.map((b) => {
                const isInactive = ['Rejected', 'Cancelled', 'Expired'].includes(b.status);
                const isNotified = b.notificationStatus?.notified;

                return (
                  <div
                    key={b.id}
                    onClick={() => setSelectedBooking(b)}
                    className="p-5 rounded-2xl bg-[var(--card)] border border-[var(--border)] hover:border-[var(--gold)]/50 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-bold text-[var(--gold-text)] bg-[var(--gold-bg)] border border-[var(--gold)]/20 px-2 py-0.5 rounded-md">
                          {b.bookingCode}
                        </span>
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-[var(--card-subtle)] text-[var(--text)]">
                          {b.status}
                        </span>
                      </div>

                      <h3 className="font-serif text-lg font-bold text-[var(--text)]">{b.fullName}</h3>

                      <div className="text-xs text-[var(--text-muted)] space-y-1">
                        <div><strong className="text-[var(--text)]">Package:</strong> {b.packageName} ({b.packagePrice})</div>
                        <div><strong className="text-[var(--text)]">Event Date:</strong> {b.eventDate} · {b.timeOfDay}</div>
                        <div className="flex items-center gap-2">
                          <strong className="text-[var(--text)]">Telegram:</strong>
                          {b.telegramUsername ? (
                            <span className="font-mono text-sky-500">@{b.telegramUsername}</span>
                          ) : (
                            <span className="italic">Phone-only client</span>
                          )}
                        </div>
                      </div>

                      {/* Notification Alert for Inactive */}
                      {isInactive && (
                        <div className="p-2.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] flex items-center justify-between text-xs">
                          <span className="text-[var(--text-muted)]">Notification:</span>
                          {isNotified ? (
                            <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Notified</span>
                            </span>
                          ) : (
                            <span className="font-semibold text-red-500 flex items-center gap-1">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Client not notified</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-[var(--border)] flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
                      <a
                        href={`tel:${b.phone}`}
                        className="text-xs font-semibold text-[var(--gold-text)] flex items-center gap-1 hover:underline"
                      >
                        <Phone className="w-3.5 h-3.5 text-[var(--gold)]" />
                        <span>Call</span>
                      </a>

                      <div className="flex items-center gap-1.5">
                        {isInactive && !isNotified && (
                          <button
                            type="button"
                            onClick={() => handleOpenTelegramModal(b)}
                            className="px-2.5 py-1 rounded-lg text-xs font-bold bg-sky-500 text-white hover:bg-sky-600 flex items-center gap-1"
                          >
                            <Send className="w-3 h-3" />
                            <span>Notify</span>
                          </button>
                        )}

                        {b.status === 'Pending' && (
                          <>
                            <button
                              onClick={(e) => handleConfirm(b.id, e)}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              Confirm
                            </button>
                            <button
                              onClick={(e) => handleStartReject(b, e)}
                              className="px-2.5 py-1 rounded-lg text-xs font-semibold text-red-600 bg-[var(--card-subtle)] border border-red-500/30 hover:bg-red-500/10"
                            >
                              Reject
                            </button>
                          </>
                        )}

                        <button
                          onClick={() => setSelectedBooking(b)}
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-[var(--card-subtle)] text-[var(--text)] hover:bg-[var(--surface)] border border-[var(--border)]"
                        >
                          Details
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* ==================== CALENDAR · PAYMENTS · NOTIFICATIONS · MY SALARY · ASSIGNMENTS ==================== */}
        {activeTab === 'Calendar' && <CalendarView bookings={bookings} onOpenBooking={setSelectedBooking} />}

        {activeTab === 'Payments' && <FinanceView customerPaymentsOnly canRecord={canRecordPayments} />}

        {activeTab === 'Notifications' && <NotificationsView canAnnounce={isOwner} onOpenBooking={(id) => void openBookingById(id)} />}

        {activeTab === 'My Salary' && <MySalaryView />}
        {activeTab === 'My Stock' && !isOwner && <MyStockView />}

        {activeTab === 'Assignments' && isOwner && <AssignmentsTracker onOpenBooking={(id) => void openBookingById(id)} />}

        {activeTab === 'Stock Management' && isOwner && <StockManagementView />}

        {/* ==================== 4. FINANCE & REPORTS VIEW (Admin Only) ==================== */}
        {activeTab === 'My Employees' && <EmployeesView />}

        {activeTab === 'Finance' && isOwner && <FinanceView canRecord />}

        {/* ==================== 5. PACKAGES VIEW ==================== */}
        {activeTab === 'Packages' && (
          <PackagesManager onShowToast={showToast} />
        )}

        {/* ==================== 4. GALLERY VIEW ==================== */}
        {activeTab === 'Gallery' && (
          <GalleryManager onShowToast={showToast} />
        )}

        {/* ==================== 5. ACTIVITY LOG VIEW ==================== */}
        {activeTab === 'Activity Log' && (
          <ActivityLogView />
        )}

        {/* ==================== 6. CUSTOMERS VIEW ==================== */}
        {activeTab === 'Customers' && (
          <CustomersView
            onNewBooking={(c) => {
              setBookingFormCustomer(c);
              setShowBookingForm(true);
            }}
            onOpenBooking={(id) => void openBookingById(id)}
          />
        )}

        {/* ==================== 7. PROFILE & PASSWORD VIEW (every role) ==================== */}
        {activeTab === 'Profile' && user && (
          <ProfilePanel
            name={user.name}
            username={user.username}
            roleLabel={user.employeeRoleLabel ? `${currentRole} · ${user.employeeRoleLabel}` : currentRole}
            details={[['Employee ID', user.employeeCode], ['Phone', user.phone], ['Email', user.email]]}
            onSaved={(m) => showToast(m)}
          />
        )}

        {/* ==================== 8. SETTINGS VIEW (All Users) ==================== */}
        {activeTab === 'Settings' && (
          <div className="space-y-6">
            {/* Top Tab Navigation */}
            <div className="border-b border-[var(--border)]">
              <div className="flex gap-1" role="tablist" aria-label="Settings sections">
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === 'profile'}
                  onClick={() => setSettingsTab('profile')}
                  className={`px-4 py-3 font-semibold text-sm relative ${
                    settingsTab === 'profile'
                      ? 'text-[var(--gold-text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  My Profile
                  {settingsTab === 'profile' && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--gold)]" />
                  )}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={settingsTab === 'system'}
                  onClick={() => setSettingsTab('system')}
                  className={`px-4 py-3 font-semibold text-sm relative ${
                    settingsTab === 'system'
                      ? 'text-[var(--gold-text)]'
                      : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                  }`}
                >
                  System Settings
                  {settingsTab === 'system' && (
                    <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[var(--gold)]" />
                  )}
                </button>
              </div>
            </div>

            {/* My Profile Tab */}
            {settingsTab === 'profile' && user && (
              <MyProfileSettings
                user={{
                  name: user.name,
                  username: user.username,
                  role: user.role,
                  employeeRoleLabel: user.employeeRoleLabel,
                  employeeCode: user.employeeCode,
                  phone: user.phone,
                  email: user.email
                }}
                currentRole={currentRole}
              />
            )}

            {/* System Settings Tab */}
            {settingsTab === 'system' && (
              <div className="space-y-6">
              {/* Phone numbers (owner edits; the public site reads them) */}
              <StudioContactSettings canEdit={user?.role === 'Studio Owner'} />

              {/* What receptionists may do with customer money */}
              {isOwner && <StaffPermissionsSettings />}

              {/* Push Notifications Setting */}
              <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
                      <Bell className="w-4 h-4 text-[var(--gold)]" />
                      <span>Notify me about new bookings</span>
                    </h3>
                    <p className="text-xs text-[var(--text-muted)] mt-1">
                      Receive instantaneous alerts directly on your phone or desktop whenever a new client submits a wedding or bridal booking.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    {pushSubscribed ? (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        <span>Enabled & Subscribed</span>
                      </span>
                    ) : pushPermission === 'denied' ? (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-red-500/10 text-red-600 border border-red-500/30 flex items-center gap-1.5">
                        <BellOff className="w-3 h-3" />
                        <span>Blocked in Browser</span>
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-zinc-500/10 text-zinc-600 dark:text-zinc-400 border border-[var(--border)]">
                        <span>Not Configured</span>
                      </span>
                    )}
                  </div>
                </div>

                {pushStatusMessage && (
                  <div className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs text-[var(--text)]">
                    {pushStatusMessage}
                  </div>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={pushLoading || pushPermission === 'unsupported'}
                    onClick={handleTogglePushNotifications}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-2 ${
                      pushSubscribed
                        ? 'bg-zinc-200 dark:bg-zinc-800 text-[var(--text)] hover:bg-zinc-300 dark:hover:bg-zinc-700'
                        : 'bg-gradient-to-r from-[#D4AF37] to-[#AA771C] text-black hover:opacity-90'
                    }`}
                  >
                    {pushLoading ? (
                      <span>Updating...</span>
                    ) : pushSubscribed ? (
                      <>
                        <BellOff className="w-3.5 h-3.5" />
                        <span>Disable Push Notifications</span>
                      </>
                    ) : (
                      <>
                        <Bell className="w-3.5 h-3.5" />
                        <span>Enable: Notify me about new bookings</span>
                      </>
                    )}
                  </button>

                  {/* Test notification button */}
                  {pushSubscribed && (
                    <button
                      type="button"
                      onClick={handleTestPushNotification}
                      className="px-3.5 py-2.5 rounded-xl text-xs font-semibold bg-[var(--card-subtle)] hover:bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] hover:border-[var(--gold)]/50 transition-colors flex items-center gap-1.5"
                    >
                      <Bell className="w-3.5 h-3.5 text-[var(--gold)]" />
                      <span>Test Notification</span>
                    </button>
                  )}

                  <span className="text-[11px] text-[var(--text-muted)]">
                    Permission is requested only upon turning this on. Telegram remains the primary notification channel.
                  </span>
                </div>

                {/* Notification sound */}
                <div className="pt-4 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
                      {soundOn ? <Volume2 className="w-4 h-4 text-[var(--gold)]" /> : <VolumeX className="w-4 h-4 text-[var(--text-muted)]" />}
                      <span>Play a sound</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                      Chime when a new booking arrives while this dashboard is open. When it is closed, your phone or computer plays its
                      own notification sound.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleTestSound}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-[var(--card-subtle)] hover:bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] hover:border-[var(--gold)]/50 transition-colors flex items-center gap-1.5"
                    >
                      <Volume2 className="w-3.5 h-3.5 text-[var(--gold)]" />
                      <span>Test sound</span>
                    </button>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={soundOn}
                      aria-label="Play a sound for new bookings"
                      onClick={toggleSound}
                      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${soundOn ? 'bg-emerald-500' : 'bg-zinc-400 dark:bg-zinc-600'}`}
                    >
                      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transform transition-transform ${soundOn ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </button>
                  </div>
                </div>
              </div>

              {/* PWA System & Version Footer */}
              <div className="p-5 rounded-2xl bg-[var(--card-subtle)] border border-[var(--border)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--text-muted)]">
                <div>
                  <div className="font-semibold text-[var(--text)] flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" />
                    <span>App Version: v1.1.0-pwa</span>
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Hawi Pictures &amp; Bridal Zone · Progressive Web App (Lighthouse Optimized)
                  </div>
                </div>

                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={handleManualCheckUpdate}
                  className="px-3.5 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] hover:border-[var(--gold)] text-xs font-semibold text-[var(--text)] transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <RotateCcw className={`w-3.5 h-3.5 text-[var(--gold)] ${checkingUpdate ? 'animate-spin' : ''}`} />
                  <span>{checkingUpdate ? 'Checking...' : 'Check for updates'}</span>
                </button>
              </div>
              </div>
            )}
          </div>
        )}
        
        </div> {/* End content wrapper */}
      </main>

      <MobileTabBar
        tabs={mobileTabs}
        active={activeTab}
        menuOpen={mobileSidebarOpen}
        onToggleMenu={() => setMobileSidebarOpen((o) => !o)}
        onSelect={(id) => {
          setActiveTab(id);
          setMobileSidebarOpen(false);
          window.scrollTo({ top: 0 });
        }}
      />

      {showBookingForm && (
        <AdminBookingForm
          initialCustomer={bookingFormCustomer ?? undefined}
          onClose={() => {
            setShowBookingForm(false);
            setBookingFormCustomer(null);
          }}
          onCreated={(booking) => {
            setShowBookingForm(false);
            setBookingFormCustomer(null);
            setSelectedBooking(booking);
            showToast(`Booking ${booking.bookingCode} registered for ${booking.fullName}.`);
          }}
        />
      )}

      {/* REASON MODAL (REQUIRED FOR REJECTION / CANCELLATION) */}
      {reasonModalTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
        >
          <div className="bg-[var(--surface)] border border-[var(--border)] rounded-3xl p-6 sm:p-8 max-w-md w-full space-y-5 shadow-2xl relative">
            <div className="space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-red-500">
                {t(reasonModalTarget.action === 'Cancelled' ? 'admin.rejectModal.cancelTitle' : 'admin.rejectModal.title')}
              </span>
              <h3 className="font-serif text-xl font-bold text-[var(--text)]">
                {getStatusLabel(reasonModalTarget.action)}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {t(reasonModalTarget.action === 'Cancelled' ? 'admin.rejectModal.cancelSubtitle' : 'admin.rejectModal.subtitle')}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-[var(--text)]">{t(reasonModalTarget.action === 'Cancelled' ? 'admin.rejectModal.cancelReasonLabel' : 'admin.rejectModal.reasonLabel')}</label>
                <select
                  value={selectedPresetReason}
                  onChange={(e) => setSelectedPresetReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)] font-medium"
                >
                  {COMMON_REASONS.map((r, i) => (
                    <option key={i} value={r} className="bg-[var(--surface)] text-[var(--text)]">
                      {getReasonLabel(r)}
                    </option>
                  ))}
                </select>
              </div>

              {reasonModalTarget.action === 'Cancelled' && canRecordPayments && (reasonModalTarget.booking.amountReceived ?? 0) > 0 && (
                <div className="space-y-1">
                  <label className="font-semibold text-[var(--text)]" htmlFor="refund-amount">Refund to client (Birr)</label>
                  <input
                    id="refund-amount"
                    type="number"
                    min={0}
                    max={reasonModalTarget.booking.amountReceived}
                    inputMode="numeric"
                    value={refundDraft}
                    onChange={(e) => setRefundDraft(e.target.value)}
                    placeholder="0 = no refund"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)] font-mono"
                  />
                  <p className="text-[10px] text-[var(--text-muted)]">
                    Received so far: {formatCurrency(reasonModalTarget.booking.amountReceived ?? 0)}. A refund lowers revenue in Finance by that amount.
                  </p>
                </div>
              )}

              {selectedPresetReason === 'Other reason' && (
                <div className="space-y-1">
                  <label className="font-semibold text-[var(--text)]">{t('admin.rejectModal.customNoteLabel')}</label>
                  <textarea
                    rows={2}
                    value={customReasonText}
                    onChange={(e) => setCustomReasonText(e.target.value)}
                    placeholder={t('admin.rejectModal.customNotePlaceholder')}
                    className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)]"
                  />
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={() => setReasonModalTarget(null)}
                className="px-4 py-2 rounded-xl border border-[var(--border)] text-xs text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                {t('admin.rejectModal.cancelButton')}
              </button>
              <button
                type="button"
                onClick={handleConfirmReasonAndOpenNotify}
                className="px-4 py-2 rounded-xl bg-red-600 text-white font-bold text-xs hover:bg-red-700 shadow-md"
              >
                {t(reasonModalTarget.action === 'Cancelled' ? 'admin.rejectModal.confirmCancelButton' : 'admin.rejectModal.confirmButton')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TELEGRAM NOTIFICATION PREVIEW & SEND MODAL */}
      {telegramModalBooking && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
        >
          <div className="bg-[var(--surface)] border border-[var(--gold)]/40 rounded-3xl p-6 sm:p-8 max-w-lg w-full space-y-5 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-full bg-sky-500/10 text-sky-500 flex items-center justify-center">
                  <Send className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-serif text-lg font-bold text-[var(--text)]">
                    {t('admin.telegramModal.title')}
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {t('admin.telegramModal.subtitle')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setTelegramModalBooking(null)}
                className="p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Client Destination Info */}
            <div className="p-3.5 rounded-2xl bg-[var(--card-subtle)] border border-[var(--border)] flex items-center justify-between text-xs">
              <div>
                <div className="font-semibold text-[var(--text)]">{telegramModalBooking.fullName}</div>
                <div className="text-[11px] text-[var(--text-muted)] font-mono">{telegramModalBooking.phone}</div>
              </div>

              <div>
                {telegramModalBooking.telegramUsername ? (
                  <span className="font-mono text-sm font-bold text-sky-500 flex items-center gap-1">
                    <Send className="w-3.5 h-3.5" />
                    <span>@{telegramModalBooking.telegramUsername}</span>
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                    {t('admin.telegramModal.phoneOnlyNotice')}
                  </span>
                )}
              </div>
            </div>

            {/* Editable Message Box */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-[var(--text)] flex items-center justify-between">
                <span>{t('admin.telegramModal.messagePreview')}</span>
                <span className="text-[10px] font-mono text-[var(--gold)]">
                  {t('admin.telegramModal.clientLangLabel')}: {telegramModalBooking.clientLanguage || 'en'}
                </span>
              </label>
              <textarea
                rows={5}
                value={editableTelegramMsg}
                onChange={(e) => setEditableTelegramMsg(e.target.value)}
                className="w-full p-3.5 rounded-2xl bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--gold)] resize-y"
              />
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-2 border-t border-[var(--border)]">
              <button
                type="button"
                onClick={handleCopyTelegramMsg}
                className="w-full sm:w-auto px-4 py-2 rounded-xl border border-[var(--border)] text-xs font-semibold text-[var(--text)] hover:bg-[var(--card-subtle)] flex items-center justify-center gap-1.5"
              >
                {copiedMsg ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedMsg ? 'Copied & Marked Notified' : 'Copy Message'}</span>
              </button>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                {telegramModalBooking.isPhoneOnly || !telegramModalBooking.telegramUsername ? (
                  <button
                    type="button"
                    onClick={handleCallPhoneOnlyClient}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[var(--gold)] text-black font-bold text-xs flex items-center justify-center gap-1.5 hover:opacity-90 shadow-md"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    <span>Call Client & Mark Notified</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleSendTelegram}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-sky-500 text-white font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-sky-600 shadow-md"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{t('admin.telegramModal.openTelegram')}</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* BOOKING DETAILS MODAL */}
      {selectedBooking && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-[var(--overlay-bg)] backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto animate-in fade-in"
          onClick={() => setSelectedBooking(null)}
        >
          <div
            className="relative max-w-2xl w-full bg-[var(--surface)] text-[var(--text)] rounded-3xl p-6 sm:p-8 shadow-2xl border border-[var(--border)] space-y-6 my-8 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--gold-text)] bg-[var(--gold-bg)] border border-[var(--gold)]/20 px-2.5 py-0.5 rounded-md">
                    {selectedBooking.bookingCode}
                  </span>
                </div>
                <h2 className="font-serif text-2xl font-bold text-[var(--text)] mt-1.5">
                  {selectedBooking.fullName}
                </h2>
                <div className="text-xs text-[var(--text-muted)]">
                  Received: {new Date(selectedBooking.createdAt).toLocaleString()}
                </div>
              </div>

              <button
                onClick={() => setSelectedBooking(null)}
                className="p-2 text-[var(--text-muted)] hover:text-[var(--text)] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Status & Immediate Action Row */}
            <div className="p-4 rounded-2xl bg-[var(--card-subtle)] border border-[var(--border)] flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-xs text-[var(--text-muted)]">Status:</div>
                <div className="text-sm font-bold mt-0.5 text-[var(--text)] flex items-center gap-2">
                  <span>{selectedBooking.status}</span>
                  {['Confirmed', 'Rejected', 'Cancelled', 'Expired'].includes(selectedBooking.status) && (
                    selectedBooking.notificationStatus?.notified ? (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Notified ({selectedBooking.notificationStatus.notifiedBy})</span>
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/10 text-red-600 border border-red-500/30 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        <span>Client not notified</span>
                      </span>
                    )
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedBooking.status === 'Pending' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleConfirm(selectedBooking.id)}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition-colors flex items-center gap-1 shadow-sm"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Confirm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartReject(selectedBooking)}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold text-red-600 bg-[var(--surface)] border border-red-500/30 hover:bg-red-500/10 transition-colors flex items-center gap-1"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </>
                )}

                {selectedBooking.status === 'Confirmed' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleComplete(selectedBooking.id)}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold text-[#141008] bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] hover:brightness-105 transition-all flex items-center gap-1 shadow-sm"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Complete</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStartCancel(selectedBooking)}
                      className="px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 bg-[var(--surface)] border border-[var(--border)] hover:bg-[var(--card-subtle)]"
                    >
                      Cancel Booking
                    </button>
                  </>
                )}

                {['Rejected', 'Cancelled', 'Expired'].includes(selectedBooking.status) && (
                  <button
                    type="button"
                    onClick={() => handleOpenTelegramModal(selectedBooking)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-500 text-white hover:bg-sky-600 flex items-center gap-1 shadow-sm"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Notify Client on Telegram</span>
                  </button>
                )}
              </div>
            </div>

            {/* Event & Package Breakdown */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-1.5">
                <div className="font-semibold text-[var(--gold)] uppercase tracking-wider text-[11px]">
                  Package & Investment
                </div>
                <div><strong className="text-[var(--text)]">Package:</strong> {selectedBooking.packageName}</div>
                <div><strong className="text-[var(--text)]">Total Investment:</strong> {selectedBooking.packagePrice}</div>
                <div><strong className="text-[var(--text)]">Required Deposit:</strong> {selectedBooking.depositRequired}</div>
                <div><strong className="text-[var(--text)]">Payment Method:</strong> {selectedBooking.paymentMethod}</div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-1.5">
                <div className="font-semibold text-[var(--gold)] uppercase tracking-wider text-[11px]">
                  Schedule & Contact
                </div>
                <div><strong className="text-[var(--text)]">Event Date:</strong> {selectedBooking.eventDate}</div>
                <div><strong className="text-[var(--text)]">Time:</strong> {selectedBooking.timeOfDay}</div>
                <div className="flex items-center gap-1.5 pt-1">
                  <strong className="text-[var(--text)]">Phone:</strong>
                  <a href={`tel:${selectedBooking.phone}`} className="text-[var(--gold-text)] font-mono font-bold hover:underline">
                    {selectedBooking.phone}
                  </a>
                </div>
                <div className="flex items-center gap-1.5">
                  <strong className="text-[var(--text)]">Telegram:</strong>
                  {selectedBooking.telegramUsername ? (
                    <span className="font-mono text-sky-500 font-bold">@{selectedBooking.telegramUsername}</span>
                  ) : (
                    <span className="text-[var(--text-muted)] italic">Phone-only client</span>
                  )}
                </div>
              </div>
            </div>

            {/* Reason if Rejected/Cancelled/Expired */}
            {(selectedBooking.rejectionReason || selectedBooking.cancellationReason) && (
              <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-xs space-y-1 text-red-700 dark:text-red-300">
                <div className="font-semibold uppercase tracking-wider text-[11px]">Reason on File:</div>
                <p>{selectedBooking.rejectionReason || selectedBooking.cancellationReason}</p>
              </div>
            )}

            {/* Notes */}
            {selectedBooking.notes && (
              <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-1">
                <div className="text-xs font-semibold text-[var(--text)]">Special Client Requests:</div>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed italic">
                  &ldquo;{selectedBooking.notes}&rdquo;
                </p>
              </div>
            )}

            {/* Team: camera men / makeup artists, their progress and completion */}
            <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-3">
              <BookingTeamPanel
                booking={selectedBooking}
                canEdit
                onSaved={(b, message) => {
                  setSelectedBooking(b);
                  showToast(message);
                }}
              />
              {!['Rejected', 'Cancelled', 'Expired'].includes(selectedBooking.status) && (
                <BookingDetailsEditor
                  key={selectedBooking.id}
                  booking={selectedBooking}
                  onSaved={(b, message) => {
                    setSelectedBooking(b);
                    showToast(message);
                  }}
                />
              )}
            </div>

            {/* Payments: what was received, what is left, and recording a new payment */}
            <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-semibold text-[var(--text)] uppercase tracking-wider">Payments</div>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)]">
                  {(selectedBooking.paymentStatus ?? 'unpaid').replace(/_/g, ' ')}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Received</div>
                  <div className="font-bold text-[var(--text)] tabular-nums">{formatCurrency(selectedBooking.amountReceived ?? 0)}</div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Package price</div>
                  <div className="font-bold text-[var(--text)] tabular-nums">{formatCurrency(selectedBooking.priceNumeric)}</div>
                </div>
                <div className="p-2 rounded-lg bg-[var(--surface)] border border-[var(--border)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Remaining</div>
                  <div className="font-bold text-[var(--text)] tabular-nums">
                    {formatCurrency(Math.max(0, selectedBooking.priceNumeric - (selectedBooking.amountReceived ?? 0)))}
                  </div>
                </div>
              </div>
              {(selectedBooking.amountAwaiting ?? 0) > 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400">
                  {formatCurrency(selectedBooking.amountAwaiting ?? 0)} deposit submitted by the client is waiting for you to confirm it.
                </p>
              )}

              {['Confirmed', 'Completed'].includes(selectedBooking.status) && !canRecordPayments && (
                <p className="text-[11px] text-[var(--text-muted)]">Recording payments is not enabled for your account. Ask the studio owner.</p>
              )}
              {['Confirmed', 'Completed'].includes(selectedBooking.status) &&
                canRecordPayments &&
                (paymentDraft === null || paymentDraft.bookingId !== selectedBooking.id ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentError('');
                      setPaymentDraft({
                        bookingId: selectedBooking.id,
                        amount: String(Math.max(0, selectedBooking.priceNumeric - (selectedBooking.amountReceived ?? 0)) || ''),
                        method: 'cash',
                        reference: ''
                      });
                    }}
                    className="w-full sm:w-auto px-3.5 py-2 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90"
                  >
                    + Record payment received
                  </button>
                ) : (
                  <div className="space-y-2 pt-1 border-t border-[var(--border)]">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                      <label className="block">
                        <span className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Amount (Birr)</span>
                        <input
                          type="number"
                          min={1}
                          inputMode="numeric"
                          aria-label="Payment amount"
                          value={paymentDraft.amount}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, amount: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)] font-mono"
                        />
                      </label>
                      <label className="block">
                        <span className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Paid by</span>
                        <select
                          aria-label="Payment method"
                          value={paymentDraft.method}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, method: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)]"
                        >
                          <option value="cash">Cash (in studio)</option>
                          {paymentAccounts.map((a) => (
                            <option key={a.provider} value={a.provider}>{a.name}</option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="block text-[10px] font-semibold text-[var(--text-muted)] mb-1">Reference (optional)</span>
                        <input
                          aria-label="Payment reference"
                          value={paymentDraft.reference}
                          maxLength={128}
                          onChange={(e) => setPaymentDraft({ ...paymentDraft, reference: e.target.value })}
                          className="w-full px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-[var(--text)] font-mono"
                        />
                      </label>
                    </div>
                    {paymentError && <p role="alert" className="text-[11px] text-red-600 dark:text-red-400">{paymentError}</p>}
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setPaymentDraft(null)}
                        className="px-3 py-2 rounded-xl text-xs font-semibold border border-[var(--border)] text-[var(--text-muted)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={paymentSaving}
                        onClick={async () => {
                          const amount = Number(paymentDraft.amount);
                          if (!Number.isFinite(amount) || amount <= 0) {
                            setPaymentError('Enter an amount greater than 0.');
                            return;
                          }
                          setPaymentSaving(true);
                          setPaymentError('');
                          try {
                            const updated = await recordBookingPayment(selectedBooking.id, {
                              amount,
                              method: paymentDraft.method,
                              referenceNumber: paymentDraft.reference.trim() || undefined
                            });
                            setSelectedBooking(updated);
                            setPaymentDraft(null);
                            showToast(`Recorded ${formatCurrency(amount)} for ${updated.bookingCode}.`);
                          } catch (err) {
                            setPaymentError(err instanceof Error ? err.message : 'Could not record the payment.');
                          } finally {
                            setPaymentSaving(false);
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold text-black bg-gradient-to-r from-[#D4AF37] to-[#AA771C] hover:opacity-90 disabled:opacity-50"
                      >
                        {paymentSaving ? 'Saving…' : 'Save payment'}
                      </button>
                    </div>
                  </div>
                ))}
            </div>

            {/* Payment Screenshot Preview */}
            <div className="space-y-2">
              <div className="text-xs font-semibold text-[var(--text)] uppercase tracking-wider">
                Payment Screenshot / Deposit Slip
              </div>
              {selectedBooking.paymentScreenshot ? (
                <div className="rounded-2xl overflow-hidden border border-[var(--border)] bg-[var(--card-subtle)] max-h-72 flex items-center justify-center p-2">
                  <img
                    src={selectedBooking.paymentScreenshot}
                    alt="Payment receipt proof"
                    className="max-h-64 object-contain rounded-lg"
                  />
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs text-[var(--text-muted)] text-center">
                  No payment screenshot was uploaded for this booking.
                </div>
              )}
            </div>

            {/* Internal Admin Note */}
            <div className="space-y-2 pt-2 border-t border-[var(--border)]">
              <div className="text-xs font-semibold text-[var(--text)]">Internal Studio Notes:</div>
              {selectedBooking.adminNotes && (
                <div className="p-3 rounded-lg bg-[var(--card-subtle)] text-xs text-[var(--gold-text)] border border-[var(--gold)]/30">
                  {selectedBooking.adminNotes}
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Add note (e.g. CBE reference confirmed, assigned Abebe)..."
                  value={adminNoteInput}
                  onChange={(e) => setAdminNoteInput(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-xs text-[var(--text)] placeholder-[var(--text-muted)] focus:outline-none focus:ring-1 focus:ring-[var(--gold)]"
                />
                <button
                  type="button"
                  onClick={() => handleSaveAdminNote(selectedBooking.id)}
                  className="px-4 py-2 rounded-xl text-xs font-bold text-[#141008] bg-gradient-to-r from-[var(--gold)] to-[var(--gold-dark)] hover:brightness-105 transition-all shadow-sm"
                >
                  Save Note
                </button>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="pt-4 border-t border-[var(--border)] flex items-center justify-between">
              <button
                type="button"
                onClick={() => handleDelete(selectedBooking.id)}
                className="text-xs text-red-600 dark:text-red-400 hover:underline flex items-center gap-1.5"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Record</span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedBooking(null)}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-[var(--card-subtle)] text-[var(--text)] hover:bg-[var(--border)] transition-colors border border-[var(--border)]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
