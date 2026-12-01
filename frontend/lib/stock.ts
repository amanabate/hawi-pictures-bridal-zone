/**
 * Stock Management: types and API calls. Every category, product, unit, quantity and price
 * figure comes from the server; nothing here is sample data.
 */
import { apiRequest, apiRequestRaw, getAdminToken } from '@/lib/api-client';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';
export type MovementType = 'initial' | 'purchase' | 'usage' | 'return' | 'damaged' | 'wasted' | 'lost' | 'expired' | 'adjustment' | 'reversal';
export type ReasonMovementType = 'usage' | 'damaged' | 'wasted' | 'lost' | 'expired';
export type UsageStatus = 'pending' | 'approved' | 'rejected';

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = { in_stock: 'In stock', low_stock: 'Low stock', out_of_stock: 'Out of stock' };
export const MOVEMENT_LABEL: Record<MovementType, string> = {
  initial: 'Opening stock',
  purchase: 'Purchase',
  usage: 'Usage',
  return: 'Returned',
  damaged: 'Damaged',
  wasted: 'Wasted',
  lost: 'Lost',
  expired: 'Expired',
  adjustment: 'Adjustment',
  reversal: 'Reversal'
};

export interface Category {
  id: number;
  name: string;
  description: string | null;
  isActive: boolean;
  /** All products, including deactivated ones. */
  products: number;
  activeProducts: number;
  outOfStock: number;
  /** Stock on hand × latest cost, active products. */
  value: number;
}
export interface Unit { id: number; name: string; abbreviation: string | null; allowsDecimals: boolean; isActive: boolean; products: number }

export interface StockMeta {
  categories: Category[];
  units: Unit[];
  employees: Array<{ id: number; name: string; roleLabel: string }>;
  /** Usage reasons, managed in Stock Usage (switched-off ones stay for old records). */
  reasons: UsageReason[];
  /** Owner and stock managers: who records stock (history filter). */
  recorders: Array<{ id: number; name: string; roleLabel: string }>;
  expiryAlertDays: number;
  /** Low when 0 < quantity ≤ this (0 = off). */
  lowStockThreshold: number;
}

export interface UsageReason {
  id: number;
  name: string;
  movementType: ReasonMovementType;
  /** Service reasons (makeup, hair, photography): the employee and the bride/customer are required. */
  requiresCustomer: boolean;
  isActive: boolean;
}

export interface CustomerOption { id: number; name: string; phone: string; bookings: number; lastEventDate: string | null }
export interface BookingOption { id: string; code: string; customerId: number | null; customerName: string; packageName: string; eventDate: string; status: string }

export const REASON_TYPE_LABEL: Record<ReasonMovementType, string> = {
  usage: 'Used for work',
  damaged: 'Damaged',
  wasted: 'Wasted',
  lost: 'Lost',
  expired: 'Expired'
};

/** Stock corrections (Products → product → Stock correction). */
export const ADJUSTMENTS: Array<{ value: string; label: string; hint: string }> = [
  { value: 'increase', label: 'Positive adjustment', hint: 'Add stock that was found or not recorded' },
  { value: 'decrease', label: 'Negative adjustment', hint: 'Take out stock that is not on the shelf' },
  { value: 'count', label: 'Physical count correction', hint: 'Set the stock to what was counted' },
  { value: 'damaged', label: 'Damaged', hint: 'Broken or spoiled' },
  { value: 'wasted', label: 'Wasted', hint: 'Spilled or thrown away' },
  { value: 'lost', label: 'Lost', hint: 'Missing' },
  { value: 'expired', label: 'Expired', hint: 'Past its date' },
  { value: 'return', label: 'Returned to the seller', hint: 'Sent back' }
];

export interface Product {
  id: number;
  name: string;
  category: { id: number; name: string } | null;
  unit: { id: number; name: string; abbreviation: string | null; allowsDecimals: boolean } | null;
  description: string | null;
  purchasePrice: number;
  quantity: number;
  /** This product's own low-stock level (null = the studio-wide level). */
  lowStockThreshold: number | null;
  /** The level that applies (0 = no low-stock alert). */
  alertLevel: number;
  stockStatus: StockStatus;
  value: number;
  /** Nearest expiry of stock on hand, from purchase batches. */
  expiryDate: string | null;
  status: 'active' | 'inactive';
  updatedAt: string | null;
}

export interface Movement {
  id: number;
  type: MovementType;
  product: { id: number; name: string | null; unit: string | null };
  category: string | null;
  /** The day it happened (can be earlier than when it was recorded). */
  movementDate: string | null;
  booking: { id: string; code: string; customerName: string } | null;
  /** Bride/customer, by the name recorded at the time. */
  customer: { id: number; name: string | null } | null;
  quantityBefore: number;
  quantityChange: number;
  quantityAfter: number;
  unitCost: number | null;
  description: string;
  user: string | null;
  employee: string | null;
  sourceType: string | null;
  sourceId: number | null;
  createdAt: string | null;
  reversed?: boolean;
}

export interface ProductDetail extends Product {
  movements: Movement[];
  purchases: Array<{ purchaseId: number; date: string; reference: string | null; quantity: number; unitCost: number; total: number; batch: string | null; expiryDate: string | null }>;
}

export interface Purchase {
  id: number;
  reference: string | null;
  purchaseDate: string;
  totalCost: number;
  paymentMethod: string | null;
  notes: string | null;
  recordedBy: string | null;
  recordedAt: string | null;
  items: Array<{ id: number; productId: number; productName: string | null; unit: string | null; quantity: number; unitCost: number; lineTotal: number; batchNumber: string | null; expiryDate: string | null }>;
}

export interface Usage {
  id: number;
  product: { id: number; name: string | null; unit: string | null };
  quantity: number;
  employee: { id: number; name: string; roleLabel: string | null } | null;
  booking: { id: string; code: string; customerName: string } | null;
  customer: { id: number; name: string | null } | null;
  reason: { id: number; name: string; movementType: ReasonMovementType } | null;
  reasonLabel: string;
  usageDate: string;
  notes: string | null;
  status: UsageStatus;
  value?: number | null;
  reportedBy: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string | null;
  createdAt: string | null;
}

export interface StockAlertItem {
  id: number;
  type: 'low_stock' | 'out_of_stock' | 'expiring' | 'expired';
  message: string;
  createdAt: string | null;
  product: { id: number; name: string | null };
}

export interface StockOverview {
  month: string;
  expiryAlertDays: number;
  totalProducts: number;
  inactiveProducts: number;
  totalQuantity: number;
  inventoryValue: number;
  lowStock: number;
  lowStockThreshold: number;
  outOfStock: number;
  expiring: number;
  purchasesThisMonth: { total: number; count: number };
  consumptionThisMonth: { value: number; count: number };
  pendingUsageReports: number;
  alerts: StockAlertItem[];
  recentMovements: Movement[];
}

export type ReportType = 'inventory' | 'by_category' | 'low_stock' | 'out_of_stock' | 'purchases' | 'usage' | 'damaged_wasted' | 'adjustments' | 'employee_usage' | 'customer_usage' | 'expiring' | 'valuation';

export const REPORTS: Array<{ type: ReportType; label: string; filters: Array<'product' | 'category' | 'employee' | 'customer' | 'dates'> }> = [
  { type: 'inventory', label: 'Current inventory', filters: ['product', 'category'] },
  { type: 'by_category', label: 'Products by category', filters: ['category'] },
  { type: 'low_stock', label: 'Low stock', filters: ['category'] },
  { type: 'out_of_stock', label: 'Out of stock', filters: ['category'] },
  { type: 'purchases', label: 'Purchases', filters: ['product', 'category', 'dates'] },
  { type: 'usage', label: 'Usage / consumption', filters: ['product', 'category', 'employee', 'customer', 'dates'] },
  { type: 'customer_usage', label: 'Usage by bride / customer', filters: ['customer', 'product', 'category', 'employee', 'dates'] },
  { type: 'damaged_wasted', label: 'Damaged & wasted', filters: ['product', 'category', 'employee', 'dates'] },
  { type: 'adjustments', label: 'Stock adjustments', filters: ['product', 'category', 'employee', 'dates'] },
  { type: 'employee_usage', label: 'Employee usage', filters: ['employee', 'category', 'dates'] },
  { type: 'expiring', label: 'Expiring products', filters: ['category'] },
  { type: 'valuation', label: 'Inventory valuation', filters: ['category'] }
];

export interface CustomerUsage {
  customer: { id: number; name: string; phone: string };
  totals: { lines: number; value: number; byProduct: Array<{ product: string | null; category: string | null; unit: string | null; quantity: number; value: number }> };
  usages: Usage[];
  pending: number;
}

export interface Report {
  type: ReportType;
  title: string;
  columns: Array<{ key: string; label: string; kind: 'text' | 'number' | 'money' }>;
  rows: Array<Record<string, string | number | null>>;
  totals: Record<string, number>;
}

const q = (params: Record<string, string | number | null | undefined>) =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined).map(([k, v]) => [k, String(v)])).toString();

export const stockApi = {
  overview: () => apiRequest<StockOverview>('/api/admin/stock/overview'),
  meta: () => apiRequest<StockMeta>('/api/admin/stock/meta'),
  saveSettings: (body: { lowStockThreshold?: number; expiryAlertDays?: number }) =>
    apiRequest<{ lowStockThreshold: number; expiryAlertDays: number }>('/api/admin/stock/settings', { method: 'PUT', body }),
  categories: () => apiRequest<Category[]>('/api/admin/stock/categories'),
  createCategory: (body: { name: string; description?: string | null }) => apiRequest<Category>('/api/admin/stock/categories', { method: 'POST', body }),
  updateCategory: (id: number, body: Record<string, unknown>) => apiRequest<Category>(`/api/admin/stock/categories/${id}`, { method: 'PATCH', body }),
  createUnit: (body: { name: string; abbreviation?: string | null; allowsDecimals?: boolean }) => apiRequest('/api/admin/stock/units', { method: 'POST', body }),
  updateUnit: (id: number, body: Record<string, unknown>) => apiRequest(`/api/admin/stock/units/${id}`, { method: 'PATCH', body }),
  products: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Product[]; meta: { page: number; perPage: number; total: number; lastPage: number } }>(`/api/admin/stock/products?${q(params)}`),
  product: (id: number) => apiRequest<ProductDetail>(`/api/admin/stock/products/${id}`),
  createProduct: (body: Record<string, unknown>) => apiRequest<Product>('/api/admin/stock/products', { method: 'POST', body }),
  updateProduct: (id: number, body: Record<string, unknown>) => apiRequest<Product>(`/api/admin/stock/products/${id}`, { method: 'PATCH', body }),
  adjust: (id: number, body: Record<string, unknown>) => apiRequest<Movement>(`/api/admin/stock/products/${id}/adjust`, { method: 'POST', body }),
  movements: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Movement[]; meta: { page: number; perPage: number; total: number; lastPage: number; hasMore: boolean } }>(`/api/admin/stock/movements?${q(params)}`),
  reverse: (id: number, reason: string) => apiRequest<Movement>(`/api/admin/stock/movements/${id}/reverse`, { method: 'POST', body: { reason } }),
  purchases: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Purchase[]; meta: { page: number; total: number; hasMore: boolean; sum: number } }>(`/api/admin/stock/purchases?${q(params)}`),
  createPurchase: (body: Record<string, unknown>) => apiRequest<Purchase>('/api/admin/stock/purchases', { method: 'POST', body }),
  usages: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Usage[]; meta: { page: number; total: number; hasMore: boolean; pending: number } }>(`/api/admin/stock/usages?${q(params)}`),
  createUsage: (body: Record<string, unknown>) => apiRequest<Usage[]>('/api/admin/stock/usages', { method: 'POST', body }),
  approveUsage: (id: number) => apiRequest<Usage>(`/api/admin/stock/usages/${id}/approve`, { method: 'POST' }),
  rejectUsage: (id: number, reason: string) => apiRequest<Usage>(`/api/admin/stock/usages/${id}/reject`, { method: 'POST', body: { reason } }),
  createReason: (body: { name: string; movementType: ReasonMovementType; requiresCustomer?: boolean }) => apiRequest<UsageReason>('/api/admin/stock/usage-reasons', { method: 'POST', body }),
  updateReason: (id: number, body: Partial<{ name: string; movementType: ReasonMovementType; requiresCustomer: boolean; isActive: boolean }>) =>
    apiRequest<UsageReason>(`/api/admin/stock/usage-reasons/${id}`, { method: 'PATCH', body }),
  /** Bookings for the usage form: code, customer and date only. */
  bookings: (search: string, customerId?: number | null) => apiRequest<BookingOption[]>(`/api/admin/stock/bookings?${q({ search, customerId })}`),
  /** Registered brides/customers (name and phone). */
  customers: (search: string) => apiRequest<CustomerOption[]>(`/api/admin/stock/customers?${q({ search })}`),
  customerUsage: (id: number) => apiRequest<CustomerUsage>(`/api/admin/stock/customers/${id}/usage`),
  /** Owner: a product's own low-stock level (null = studio-wide). */
  setThreshold: (id: number, threshold: number | null) => apiRequest<Product>(`/api/admin/stock/products/${id}/alert-threshold`, { method: 'PUT', body: { threshold } }),
  report: (params: Record<string, string | number | null | undefined>) => apiRequest<Report>(`/api/admin/stock/reports?${q(params)}`),
  /** CSV download with the session token (a plain link cannot send it). */
  async downloadReportCsv(params: Record<string, string | number | null | undefined>, filename: string) {
    const res = await fetch(`/api/admin/stock/reports?${q({ ...params, export: 'csv' })}`, { headers: { Authorization: `Bearer ${getAdminToken() ?? ''}`, Accept: 'text/csv' } });
    if (!res.ok) throw new Error('Could not export the report.');
    const url = URL.createObjectURL(await res.blob());
    const a = Object.assign(document.createElement('a'), { href: url, download: filename });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }
};

/** Employee side: report products used (approved by the owner), see own reports. No prices, no stock levels. */
export const myStockApi = {
  products: () => apiRequest<Array<{ id: number; name: string; category: string | null; unit: string | null; allowsDecimals: boolean }>>('/api/admin/me/stock/products'),
  usages: () => apiRequest<Usage[]>('/api/admin/me/stock/usages'),
  reasons: () => apiRequest<Array<{ id: number; name: string; movementType: ReasonMovementType; requiresCustomer: boolean }>>('/api/admin/me/stock/reasons'),
  report: (body: Record<string, unknown>) => apiRequest<Usage[]>('/api/admin/me/stock/usages', { method: 'POST', body })
};

export const qty = (n: number | null | undefined) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('en-US', { maximumFractionDigits: 3 }));

export const newRequestId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

/** Today in Addis Ababa (YYYY-MM-DD), the studio's calendar day. */
export const addisToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Addis_Ababa' });
