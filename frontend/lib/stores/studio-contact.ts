import { useSyncExternalStore } from 'react';
import { apiRequest } from '@/lib/api-client';
import { ApiStore, createApiStore } from '@/lib/stores/api-store';
import {
  ContactPhone,
  DEFAULT_CONTACT_PHONES,
  DEFAULT_DEPOSIT_ACCOUNTS,
  PAYMENT_PROVIDERS,
  PaymentMethod,
  PaymentProvider
} from '@/data/packages';

/**
 * Studio phone numbers and deposit accounts, as edited by the owner in
 * Admin → Settings. Every page reads them from here, so a saved change shows
 * up across the site. The last values from the server are cached so the
 * offline page and the first paint show the real numbers.
 */

export interface StoredPhone {
  label: string;
  number: string;
}

export interface StoredAccount {
  provider: PaymentProvider;
  accountName: string;
  accountNumber: string;
}

export interface StudioContact {
  phones: StoredPhone[];
  accounts: StoredAccount[];
}

const CACHE_KEY = 'hawi_studio_contact_v1';

const DEFAULTS: StudioContact = { phones: DEFAULT_CONTACT_PHONES, accounts: DEFAULT_DEPOSIT_ACCOUNTS };

function isValid(value: unknown): value is StudioContact {
  const v = value as StudioContact | null;
  return !!v && Array.isArray(v.phones) && v.phones.length >= 2 && Array.isArray(v.accounts) && v.accounts.length > 0;
}

function readCache(): StudioContact {
  if (typeof window === 'undefined') return DEFAULTS;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    return isValid(cached) ? cached : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

function writeCache(value: StudioContact): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(value));
  } catch {
    // storage full or blocked: the defaults still work
  }
}

const store: ApiStore<StudioContact> = createApiStore<StudioContact>(readCache(), async (): Promise<StudioContact> => {
  const data = await apiRequest<{ contact_phones: StoredPhone[]; deposit_accounts: StoredAccount[] }>(
    '/api/public/settings/public',
    { auth: false }
  );
  const next = { phones: data.contact_phones, accounts: data.deposit_accounts };
  if (!isValid(next)) return store.getSnapshot();
  writeCache(next);
  return next;
});

/** "0988018016" → "0988 01 80 16"; other lengths are returned unchanged. */
export function formatPhone(number: string): string {
  const d = number.replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)} ${d.slice(8)}` : number;
}

function toContactPhones(phones: StoredPhone[]): ContactPhone[] {
  return phones.map((p) => ({ label: p.label, raw: p.number, display: formatPhone(p.number) }));
}

function toPaymentMethods(accounts: StoredAccount[]): PaymentMethod[] {
  return accounts
    .filter((a) => PAYMENT_PROVIDERS[a.provider])
    .map((a) => ({ ...PAYMENT_PROVIDERS[a.provider], provider: a.provider, accountName: a.accountName, accountNumber: a.accountNumber }));
}

// Derived arrays are memoised per snapshot so hooks return stable references.
let lastSnapshot: StudioContact | null = null;
let lastPhones: ContactPhone[] = [];
let lastMethods: PaymentMethod[] = [];
function derived(snapshot: StudioContact) {
  if (snapshot !== lastSnapshot) {
    lastSnapshot = snapshot;
    lastPhones = toContactPhones(snapshot.phones);
    lastMethods = toPaymentMethods(snapshot.accounts);
  }
  return { phones: lastPhones, methods: lastMethods };
}

const serverSnapshot = () => DEFAULTS;

export function useStudioContact(): StudioContact {
  return useSyncExternalStore(store.subscribe, store.getSnapshot, serverSnapshot);
}

/** The studio's two phone lines (index 0: bookings, index 1: salon). */
export function useContactPhones(): ContactPhone[] {
  return derived(useStudioContact()).phones;
}

/** Accounts customers can pay the deposit into, in the owner's order. */
export function usePaymentMethods(): PaymentMethod[] {
  return derived(useStudioContact()).methods;
}

/** Current primary phone without subscribing (for message templates). */
export function getPrimaryPhone(): string {
  return store.getSnapshot().phones[0]?.number ?? DEFAULT_CONTACT_PHONES[0].number;
}

/** Owner-only save; resolves once the server accepted it, then every page updates. */
export async function saveStudioContact(next: StudioContact): Promise<StudioContact> {
  const data = await apiRequest<{ contact_phones: StoredPhone[]; deposit_accounts: StoredAccount[] }>(
    '/api/admin/studio-contact',
    { method: 'PUT', body: next }
  );
  const saved = { phones: data.contact_phones, accounts: data.deposit_accounts };
  writeCache(saved);
  store.set(saved);
  return saved;
}
