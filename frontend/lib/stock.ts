/**
 * Stock Management: types and API calls. Every product, category, unit, supplier, quantity, price and
 * figure comes from the server; nothing here is sample data.
 */
import { apiRequest, apiRequestRaw, getAdminToken } from '@/lib/api-client';

export type StockStatus = 'in_stock' | 'low_stock' | 'out_of_stock';
export type MovementType = 'initial' | 'purchase' | 'usage' | 'return' | 'damaged' | 'expired' | 'adjustment' | 'reversal';
export type UsageStatus = 'pending' | 'approved' | 'rejected';

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = { in_stock: 'In stock', low_stock: 'Low stock', out_of_stock: 'Out of stock' };
export const MOVEMENT_LABEL: Record<MovementType, string> = {
  initial: 'Opening stock',
  purchase: 'Purchase',
  usage: 'Usage',
  return: 'Returned',
  damaged: 'Damaged',
  expired: 'Expired',
  adjustment: 'Adjustment',
  reversal: 'Reversal'
};

export interface Category { id: number; name: string; description: string | null; isActive: boolean; products: number }
export interface Unit { id: number; name: string; abbreviation: string | null; allowsDecimals: boolean; isActive: boolean; products: number }

export interface StockMeta {
  categories: Category[];
  units: Unit[];
  suppliers: Array<{ id: number; name: string; isActive: boolean }>;
  employees: Array<{ id: number; name: string; roleLabel: string }>;
  reasons: Array<{ value: string; label: string }>;
  expiryAlertDays: number;
}

export interface Product {
  id: number;
  sku: string;
  name: string;
  category: { id: number; name: string } | null;
  unit: { id: number; name: string; abbreviation: string | null; allowsDecimals: boolean } | null;
  description: string | null;
  purchasePrice: number;
  sellingPrice: number | null;
  quantity: number;
  minStock: number;
  stockStatus: StockStatus;
  value: number;
  supplier: { id: number; name: string } | null;
  expiryDate: string | null;
  status: 'active' | 'inactive';
  updatedAt: string | null;
}

export interface Movement {
  id: number;
  type: MovementType;
  product: { id: number; name: string | null; sku: string | null; unit: string | null };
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
  purchases: Array<{ purchaseId: number; date: string; reference: string | null; supplier: string | null; quantity: number; unitCost: number; total: number; batch: string | null; expiryDate: string | null }>;
}

export interface Purchase {
  id: number;
  reference: string | null;
  purchaseDate: string;
  supplier: { id: number; name: string } | null;
  totalCost: number;
  paymentMethod: string | null;
  notes: string | null;
  recordedBy: string | null;
  recordedAt: string | null;
  items: Array<{ id: number; productId: number; productName: string | null; unit: string | null; quantity: number; unitCost: number; lineTotal: number; batchNumber: string | null; expiryDate: string | null }>;
}

export interface Usage {
  id: number;
  product: { id: number; name: string | null; sku: string | null; unit: string | null };
  quantity: number;
  employee: { id: number; name: string; roleLabel: string } | null;
  booking: { id: string; code: string; customerName: string } | null;
  reason: string;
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

export interface Supplier {
  id: number;
  name: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  notes: string | null;
  isActive: boolean;
  purchasesCount: number;
  productsCount: number;
  totalPurchased: number;
  lastPurchaseDate: string | null;
}

export interface SupplierDetail extends Supplier {
  purchaseHistory: Purchase[];
  productsSupplied: Array<{ id: number; name: string; sku: string; quantity: number; unit: string | null; status: string }>;
}

export interface StockAlertItem {
  id: number;
  type: 'low_stock' | 'out_of_stock' | 'expiring' | 'expired';
  message: string;
  createdAt: string | null;
  product: { id: number; name: string | null; sku: string | null };
}

export interface StockOverview {
  month: string;
  expiryAlertDays: number;
  totalProducts: number;
  inactiveProducts: number;
  totalQuantity: number;
  inventoryValue: number;
  lowStock: number;
  outOfStock: number;
  expiring: number;
  purchasesThisMonth: { total: number; count: number };
  consumptionThisMonth: { value: number; count: number };
  pendingUsageReports: number;
  alerts: StockAlertItem[];
  recentMovements: Movement[];
}

export type ReportType = 'inventory' | 'low_stock' | 'out_of_stock' | 'purchases' | 'usage' | 'employee_usage' | 'supplier_purchases' | 'expiring' | 'valuation';

export const REPORTS: Array<{ type: ReportType; label: string; filters: Array<'product' | 'category' | 'employee' | 'supplier' | 'dates'> }> = [
  { type: 'inventory', label: 'Current inventory', filters: ['product', 'category', 'supplier'] },
  { type: 'low_stock', label: 'Low stock', filters: ['category', 'supplier'] },
  { type: 'out_of_stock', label: 'Out of stock', filters: ['category', 'supplier'] },
  { type: 'purchases', label: 'Purchases', filters: ['product', 'category', 'supplier', 'dates'] },
  { type: 'usage', label: 'Usage / consumption', filters: ['product', 'category', 'employee', 'dates'] },
  { type: 'employee_usage', label: 'Employee usage', filters: ['employee', 'category', 'dates'] },
  { type: 'supplier_purchases', label: 'Supplier purchases', filters: ['supplier', 'dates'] },
  { type: 'expiring', label: 'Expiring products', filters: ['category', 'supplier'] },
  { type: 'valuation', label: 'Inventory valuation', filters: ['category', 'supplier'] }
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
  saveSettings: (expiryAlertDays: number) => apiRequest<{ expiryAlertDays: number }>('/api/admin/stock/settings', { method: 'PUT', body: { expiryAlertDays } }),
  createCategory: (body: { name: string; description?: string | null }) => apiRequest('/api/admin/stock/categories', { method: 'POST', body }),
  updateCategory: (id: number, body: Record<string, unknown>) => apiRequest(`/api/admin/stock/categories/${id}`, { method: 'PATCH', body }),
  createUnit: (body: { name: string; abbreviation?: string | null; allowsDecimals?: boolean }) => apiRequest('/api/admin/stock/units', { method: 'POST', body }),
  updateUnit: (id: number, body: Record<string, unknown>) => apiRequest(`/api/admin/stock/units/${id}`, { method: 'PATCH', body }),
  products: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Product[]; meta: { page: number; perPage: number; total: number; lastPage: number } }>(`/api/admin/stock/products?${q(params)}`),
  product: (id: number) => apiRequest<ProductDetail>(`/api/admin/stock/products/${id}`),
  createProduct: (body: Record<string, unknown>) => apiRequest<Product>('/api/admin/stock/products', { method: 'POST', body }),
  updateProduct: (id: number, body: Record<string, unknown>) => apiRequest<Product>(`/api/admin/stock/products/${id}`, { method: 'PATCH', body }),
  adjust: (id: number, body: Record<string, unknown>) => apiRequest<Movement>(`/api/admin/stock/products/${id}/adjust`, { method: 'POST', body }),
  movements: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Movement[]; meta: { page: number; total: number; hasMore: boolean } }>(`/api/admin/stock/movements?${q(params)}`),
  reverse: (id: number, reason: string) => apiRequest<Movement>(`/api/admin/stock/movements/${id}/reverse`, { method: 'POST', body: { reason } }),
  purchases: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Purchase[]; meta: { page: number; total: number; hasMore: boolean; sum: number } }>(`/api/admin/stock/purchases?${q(params)}`),
  createPurchase: (body: Record<string, unknown>) => apiRequest<Purchase>('/api/admin/stock/purchases', { method: 'POST', body }),
  usages: (params: Record<string, string | number | null | undefined>) =>
    apiRequestRaw<{ data: Usage[]; meta: { page: number; total: number; hasMore: boolean; pending: number } }>(`/api/admin/stock/usages?${q(params)}`),
  createUsage: (body: Record<string, unknown>) => apiRequest<Usage[]>('/api/admin/stock/usages', { method: 'POST', body }),
  approveUsage: (id: number) => apiRequest<Usage>(`/api/admin/stock/usages/${id}/approve`, { method: 'POST' }),
  rejectUsage: (id: number, reason: string) => apiRequest<Usage>(`/api/admin/stock/usages/${id}/reject`, { method: 'POST', body: { reason } }),
  suppliers: (params: Record<string, string | number | null | undefined>) => apiRequest<Supplier[]>(`/api/admin/stock/suppliers?${q(params)}`),
  supplier: (id: number) => apiRequest<SupplierDetail>(`/api/admin/stock/suppliers/${id}`),
  createSupplier: (body: Record<string, unknown>) => apiRequest<Supplier>('/api/admin/stock/suppliers', { method: 'POST', body }),
  updateSupplier: (id: number, body: Record<string, unknown>) => apiRequest<SupplierDetail>(`/api/admin/stock/suppliers/${id}`, { method: 'PATCH', body }),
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
  products: () => apiRequest<Array<{ id: number; name: string; sku: string; category: string | null; unit: string | null; allowsDecimals: boolean }>>('/api/admin/me/stock/products'),
  usages: () => apiRequest<Usage[]>('/api/admin/me/stock/usages'),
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
