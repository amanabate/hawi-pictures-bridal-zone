/**
 * My Employees: shared types, labels and API calls. Every number on these
 * pages comes from the server (employees, salary rates, monthly salary records
 * and salary transactions); nothing here is sample data.
 */
import { useEffect, useState } from 'react';
import { apiRequest, apiRequestRaw } from '@/lib/api-client';

export type EmployeeRole = 'camera_man' | 'makeup_artist' | 'receptionist' | 'cleaner';
export type EmploymentStatus = 'active' | 'inactive' | 'suspended';
export type SalaryStatus = 'unpaid' | 'partially_paid' | 'fully_paid';
export type SalaryTxType = 'advance' | 'payment' | 'withdrawal' | 'adjustment';

export const ROLE_OPTIONS: Array<{ value: EmployeeRole; label: string }> = [
  { value: 'camera_man', label: 'Camera Man' },
  { value: 'makeup_artist', label: 'Makeup Artist' },
  { value: 'receptionist', label: 'Receptionist' },
  { value: 'cleaner', label: 'Cleaner' }
];

export const STATUS_LABEL: Record<EmploymentStatus, string> = { active: 'Active', inactive: 'Inactive', suspended: 'Suspended' };

export const TX_LABEL: Record<SalaryTxType, string> = {
  advance: 'Salary Advance',
  payment: 'Salary Payment',
  withdrawal: 'Salary Withdrawal',
  adjustment: 'Salary Adjustment'
};

export interface EmployeeRow {
  id: number;
  employeeCode: string;
  fullName: string;
  role: EmployeeRole;
  roleLabel: string;
  phone: string;
  email: string | null;
  status: EmploymentStatus;
  startDate: string;
  monthlySalary: number | null;
}

export interface EmployeeProfile extends EmployeeRow {
  account: { username: string; canSignIn: boolean; accessLevel: string } | null;
  salaryHistory: Array<{ id: number; amount: number; effectiveFrom: string; reason: string | null; changedBy: string | null; changedAt: string | null }>;
  totalOutstanding: number;
  monthsWithRecords: string[];
}

export interface SalaryFigures {
  baseSalary: number;
  adjustments: number;
  payable: number;
  paid: number;
  withdrawn: number;
  remaining: number;
  status: SalaryStatus;
}

export interface SalaryRow extends SalaryFigures {
  salaryMonthId: number;
  employeeId: number;
  employeeCode: string;
  fullName: string;
  role: EmployeeRole;
  roleLabel: string;
  employeeStatus: EmploymentStatus;
  earlierOutstanding: number;
  earlierOutstandingMonths: Array<{ month: string; remaining: number }>;
}

export interface SalaryMonthOverview {
  month: string;
  latestOpenableMonth: string;
  summary: {
    totalEmployees: number;
    totalExpected: number;
    totalPaid: number;
    totalRemaining: number;
    fullyPaid: number;
    partiallyPaid: number;
    unpaid: number;
    earlierOutstanding: number;
  };
  rows: SalaryRow[];
}

export interface SalaryTransaction {
  id: string;
  type: SalaryTxType;
  amount: number;
  date: string;
  method: string | null;
  description: string | null;
  recordedBy: string | null;
  recordedAt: string | null;
}

export interface EmployeeSalaryMonth {
  month: string;
  employee: { id: number; employeeCode: string; fullName: string; role: EmployeeRole; roleLabel: string; status: EmploymentStatus };
  record: (SalaryFigures & { salaryMonthId: number }) | null;
  transactions: SalaryTransaction[];
  outstandingMonths: Array<SalaryFigures & { month: string; salaryMonthId: number }>;
  totalOutstanding: number;
  monthsWithRecords: string[];
}

export interface Invitation {
  id: number;
  inviteeName: string;
  phone: string | null;
  email: string | null;
  role: EmployeeRole;
  roleLabel: string;
  proposedSalary: number;
  status: 'pending' | 'accepted' | 'expired' | 'revoked';
  token: string | null;
  createdAt: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  sendCount: number;
  employee: { id: number; employeeCode: string; fullName: string } | null;
}

// ------------------------------------------------------------------ formatting

export const birr = (n: number | null | undefined) => (n === null || n === undefined ? '—' : `${(Math.round(n * 100) / 100).toLocaleString('en-US')} Birr`);

export const monthLabel = (month: string) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export const shiftMonth = (month: string, delta: number) => {
  const d = new Date(`${month}-15T12:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
};

export const dateLabel = (iso: string | null | undefined, withTime = false) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleString('en-US', {
        day: 'numeric', month: 'short', year: 'numeric',
        ...(withTime ? { hour: 'numeric', minute: '2-digit' } : {}),
        timeZone: iso.length === 10 ? 'UTC' : 'Africa/Addis_Ababa'
      })
    : '—';

export const invitationLink = (token: string) => `${window.location.origin}/join/${token}`;

// ------------------------------------------------------------------ API

export const employeesApi = {
  list: (params: URLSearchParams) =>
    apiRequestRaw<{ data: EmployeeRow[]; meta: { page: number; perPage: number; total: number; lastPage: number }; counts: Record<'all' | EmploymentStatus, number> }>(
      `/api/admin/employees?${params}`
    ),
  get: (id: number) => apiRequest<EmployeeProfile>(`/api/admin/employees/${id}`),
  create: (body: Record<string, unknown>) => apiRequest<EmployeeProfile>('/api/admin/employees', { method: 'POST', body }),
  update: (id: number, body: Record<string, unknown>) => apiRequest<EmployeeProfile>(`/api/admin/employees/${id}`, { method: 'PATCH', body }),
  changeSalary: (id: number, body: { amount: number; effectiveFrom: string; reason?: string }) =>
    apiRequest<EmployeeProfile>(`/api/admin/employees/${id}/salary`, { method: 'POST', body }),
  salaryMonth: (id: number, month: string) => apiRequest<EmployeeSalaryMonth>(`/api/admin/employees/${id}/salary-month?month=${month}`),
  monthOverview: (month: string) => apiRequest<SalaryMonthOverview>(`/api/admin/salaries?month=${month}`),
  recordTransaction: (salaryMonthId: number, body: Record<string, unknown>) =>
    apiRequest<EmployeeSalaryMonth>(`/api/admin/salaries/${salaryMonthId}/transactions`, { method: 'POST', body }),
  invitations: () => apiRequestRaw<{ data: Invitation[]; counts: Record<Invitation['status'], number> }>('/api/admin/employee-invitations'),
  invite: (body: Record<string, unknown>) => apiRequest<Invitation>('/api/admin/employee-invitations', { method: 'POST', body }),
  resend: (id: number) => apiRequest<Invitation>(`/api/admin/employee-invitations/${id}/resend`, { method: 'POST' }),
  revoke: (id: number) => apiRequest<Invitation>(`/api/admin/employee-invitations/${id}/revoke`, { method: 'POST' }),
  stats: () =>
    apiRequest<{ activeEmployees: number; pendingInvitations: number; month: string; monthExpected: number; monthPaid: number; outstandingAllMonths: number }>(
      '/api/admin/employees/stats'
    )
};

/** Active employees for assigning staff to bookings (owner and receptionist). */
export function useEmployeeDirectory() {
  const [list, setList] = useState<Array<{ id: number; name: string; role: EmployeeRole; roleLabel: string }>>([]);
  useEffect(() => {
    let alive = true;
    apiRequest<Array<{ id: number; name: string; role: EmployeeRole; roleLabel: string }>>('/api/admin/employees/directory')
      .then((d) => alive && setList(d))
      .catch(() => alive && setList([]));
    return () => {
      alive = false;
    };
  }, []);
  return list;
}

/** "11000" → 11000, rejecting blanks, negatives and junk. */
export function parseAmount(value: string, allowNegative = false): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  if (!allowNegative && n < 0) return null;
  return Math.round(n * 100) / 100;
}
