/**
 * Stock Management: types and API calls. Every category, product, unit, quantity and price
 * figure comes from the server; nothing here is sample data.
 */
import { apiRequest, apiRequestRaw, getAdminToken } from '@/lib/api-client';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';
export type MovementType = 'initial' | 'purchase' | 'distribution' | 'employee_return' | 'usage' | 'return' | 'damaged' | 'wasted' | 'lost' | 'expired' | 'adjustment' | 'reversal';

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = { in_stock: 'In stock', low_stock: 'Low stock', out_of_stock: 'Out of stock' };
export const MOVEMENT_LABEL: Record<MovementType, string> = {
  initial: 'Opening stock',
  purchase: 'Purchase',
  distribution: 'Given to employee',
  employee_return: 'Returned by employee',
  usage: 'Usage (old)',
  return: 'Returned to seller',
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
export interface StockMeta {
  categories: Category[];
  /** Unit suggestions for the product form (the unit is typed freely). */
  units: string[];
  employees: Array<{ id: number; name: string; roleLabel: string }>;
  /** Owner and stock managers: who records stock (history filter). */
  recorders: Array<{ id: number; name: string; roleLabel: string }>;
  expiryAlertDays: number;
  /** Low when 0 < quantity ≤ this (0 = off). */
  lowStockThreshold: number;
}

export interface CustomerOption { id: number; name: string; phone: string; bookings: number; lastEventDate: string | null }
export interface BookingOption { id: string; code: string; customerId: number | null; customerName: string; packageName: string; eventDate: string; status: string }

/** Stock adjustments (Products → Adjust). Store stock never goes below zero. */
export const ADJUSTMENTS: Array<{ value: 'damaged' | 'wasted' | 'lost' | 'count'; label: string; hint: string }> = [
  { value: 'damaged', label: 'Damaged', hint: 'Broken or spoiled' },
  { value: 'wasted', label: 'Wasted', hint: 'Spilled or thrown away' },
  { value: 'lost', label: 'Lost', hint: 'Missing' },
  { value: 'count', label: 'Physical count correction', hint: 'Set the stock to what was counted on the shelf' }
];

export interface Product {
  id: number;
  name: string;
  category: { id: number; name: string } | null;
  amountUnit: string;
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
  product: { id: number; name: string | null; amountUnit: string | null };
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
  items: Array<{ id: number; productId: number; productName: string | null; amountUnit: string | null; quantity: number; unitCost: number; lineTotal: number; batchNumber: string | null; expiryDate: string | null }>;
}

/** Products given to an employee (they hold them until used or returned). */
export interface Distribution {
  id: number;
  product: { id: number; name: string | null; amountUnit: string | null };
  quantity: number;
  employee: { id: number; name: string; roleLabel: string | null } | null;
  booking: { id: string; code: string; customerName: string } | null;
  customer: { id: number; name: string | null } | null;
  usageDate: string;
  notes: string | null;
  value?: number | null;
  /** Who gave it out. */
  reportedBy: string | null;
  createdAt: string | null;
}

export interface StockReturn {
  id: number;
  product: { id: number; name: string | null; amountUnit: string | null };
  employee: { id: number; name: string };
  quantity: number;
  reason: string | null;
  date: string;
  recordedBy: string | null;
  createdAt: string | null;
}

/** What one employee holds of one product: received − returned. */
export interface Holding {
  employeeId: number;
  employeeName: string | null;
  productId: number;
  productName: string | null;
  amountUnit: string | null;
  received: number;
  returned: number;
  held: number;
  lastGiven: string | null;
}

/** The signed-in employee's own stock (no prices, nobody else's). */
export interface MyStock {
  holdings: Array<{ productId: number; product: string | null; amountUnit: string | null; received: number; returned: number; held: number; lastGiven: string | null; customer: string | null; booking: string | null }>;
  history: Array<{ type: 'received' | 'returned'; date: string; at: string | null; product: string | null; amountUnit: string | null; quantity: number; customer: string | null; booking: string | null; note: string | null }>;
}

export interface StockAlertItem {
  id: number;
  type: 'low_stock' | 'out_of_stock' | 'expiring' | 'expired';
  message: string;
  createdAt: string | null;
  product: { id: number; name: string | null };
}

export interface StockOverview {
  totalProducts: number;
  totalQuantity: number;
  lowStock: number;
  outOfStock: number;
  lowStockThreshold: number;
  lowProducts: Array<{ id: number; name: string; quantity: number; amountUnit: string | null; stockStatus: StockStatus }>;
  recentPurchases: Movement[];
  recentDistributions: Movement[];
}

export type ReportType = 'inventory' | 'purchases' | 'distributions' | 'employee_stock' | 'returns' | 'damaged_wasted';

export const REPORTS: Array<{ type: ReportType; label: string; filters: Array<'product' | 'category' | 'employee' | 'dates'> }> = [
  { type: 'inventory', label: 'Current inventory', filters: ['product', 'category'] },
  { type: 'purchases', label: 'Purchase history', filters: ['product', 'category', 'dates'] },
  { type: 'distributions', label: 'Employee distribution history', filters: ['employee', 'product', 'dates'] },
  { type: 'employee_stock', label: 'Employee current stock', filters: ['employee', 'product'] },
  { type: 'returns', label: 'Returned products', filters: ['employee', 'product', 'dates'] },
  { type: 'damaged_wasted', label: 'Damaged / lost products', filters: ['product', 'category', 'dates'] }
];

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
  /** Fix a wrong quantity or price (stock and the Finance expense follow; the history shows the fix). */
  updatePurchase: (id: number, body: { quantity: number; unitCost: number; reason?: string | null; itemId?: number }) =>
    apiRequest<Purchase>(`/api/admin/stock/purchases/${id}`, { method: 'PATCH', body }),
  distributions: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Distribution[]; meta: { page: number; perPage: number; total: number; lastPage: number } }>(`/api/admin/stock/distributions?${q(params)}`),
  distribute: (body: { employeeId: number; productId: number; quantity: number; customerId?: number | null; bookingId?: string | null; notes?: string | null; requestId: string }) =>
    apiRequest<Distribution>('/api/admin/stock/distributions', { method: 'POST', body }),
  returns: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: StockReturn[]; meta: { page: number; perPage: number; total: number; lastPage: number } }>(`/api/admin/stock/returns?${q(params)}`),
  createReturn: (body: { employeeId: number; productId: number; quantity: number; reason?: string | null; requestId: string }) =>
    apiRequest<StockReturn>('/api/admin/stock/returns', { method: 'POST', body }),
  /** What employees hold now (only what they still have). */
  holdings: (employeeId?: number | null) => apiRequest<Holding[]>(`/api/admin/stock/holdings?${q({ employeeId })}`),
  /** Bookings for the usage form: code, customer and date only. */
  bookings: (search: string, customerId?: number | null) => apiRequest<BookingOption[]>(`/api/admin/stock/bookings?${q({ search, customerId })}`),
  /** Registered brides/customers (name and phone). */
  customers: (search: string) => apiRequest<CustomerOption[]>(`/api/admin/stock/customers?${q({ search })}`),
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

/** Employee side: My Stock (what they were given and returned). Read-only. */
export const myStockApi = {
  get: () => apiRequest<MyStock>('/api/admin/me/stock')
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
