import { useSyncExternalStore } from 'react';
import { PACKAGES_DATA, WeddingPackage } from '@/data/packages';
import { GALLERY_SECTION_DATA } from '@/data/gallery';
import { ApiError, apiRequest, DATA_CHANGED_EVENT, hasAdminSession } from '@/lib/api-client';
import { createApiStore } from '@/lib/stores/api-store';
import { getBookings } from '@/lib/storage';

// ==========================================
// 1. TYPES & INTERFACES
// ==========================================

export type PackageBadge = 'none' | 'popular' | 'special';
export type ItemStatus = 'active' | 'hidden';

export interface ManagedPackage {
  id: string;
  name: string; // Default English/Primary
  nameEnglish: string;
  nameAfaanOromoo: string;
  nameAmharic: string;
  tagline: string;
  price: number; // numeric ETB
  priceDisplay: string; // e.g. "85,000 ETB"
  depositAmount: string; // e.g. "25,000 ETB"
  badge: PackageBadge;
  status: ItemStatus;
  category: 'photography' | 'bridal_salon' | 'full_wedding' | 'cinema' | 'special';
  categoryLabel: string;
  daysCoverage: string;
  team: string;
  image: string;
  features: string[]; // included items
  deliverables: string[];
  idealFor: string;
  order: number;
  deletedAt?: string | null; // ISO date string if in trash
}

export type GalleryCategory = 'Wedding' | 'Bridal' | 'Makeup' | 'Traditional' | 'Studio';

export interface ManagedGalleryItem {
  id: string;
  title: string; // Caption
  titleEnglish?: string;
  titleAfaanOromoo?: string;
  titleAmharic?: string;
  description: string;
  descriptionEnglish?: string;
  descriptionAfaanOromoo?: string;
  descriptionAmharic?: string;
  category: GalleryCategory;
  type: 'image' | 'video';
  url: string; // Image path/data URL or video link
  videoEmbedUrl?: string;
  featured: boolean;
  status: ItemStatus;
  order: number;
  createdAt: string;
  deletedAt?: string | null; // ISO date string if in trash
}

export interface ActivityLogItem {
  id: string;
  action: string;
  category: 'packages' | 'gallery' | 'bookings' | 'system';
  details: string;
  timestamp: string;
}

// ==========================================
// 2. INITIAL SNAPSHOTS (server render / before the API responds)
// ==========================================

const INITIAL_PACKAGES: ManagedPackage[] = PACKAGES_DATA.map((p, idx) => ({
  id: p.id,
  name: p.name,
  nameEnglish: p.nameEnglish || p.name,
  nameAfaanOromoo: p.nameAfaanOromoo || p.name,
  nameAmharic: p.nameAmharic || p.name,
  tagline: p.tagline,
  price: p.price,
  priceDisplay: p.priceDisplay,
  depositAmount: p.depositAmount,
  badge: (p.badge as PackageBadge) || (p.isSpecial ? 'special' : p.popular ? 'popular' : 'none'),
  status: 'active',
  category: p.category,
  categoryLabel: p.categoryLabel,
  daysCoverage: p.daysCoverage,
  team: p.team,
  image: p.image,
  features: p.features,
  deliverables: p.deliverables,
  idealFor: p.idealFor,
  order: idx
}));

const INITIAL_GALLERY: ManagedGalleryItem[] = GALLERY_SECTION_DATA.photos.map((photo, idx) => ({
  id: photo.id,
  title: photo.caption.slice(0, 48),
  description: photo.caption,
  category: photo.category,
  type: 'image',
  url: photo.imageUrl,
  featured: idx < 4,
  status: 'active',
  order: idx,
  createdAt: new Date(0).toISOString()
}));

const NO_LOGS: ActivityLogItem[] = [];

// ==========================================
// 3. API <-> UI MAPPING
// ==========================================

type I18n = { en?: string | null; om?: string | null; am?: string | null };

interface ApiPackage {
  id: string;
  display_name: string;
  name: I18n;
  tagline: string | null;
  price_birr: number;
  price_display: string | null;
  deposit_display: string | null;
  badge: PackageBadge;
  status: string;
  category: ManagedPackage['category'];
  category_label: string | null;
  days_coverage: string | null;
  team: string | null;
  image: string | null;
  features: string[];
  deliverables: string[];
  ideal_for: string | null;
  sort_order: number;
  deleted_at: string | null;
}

function packageFromApi(p: ApiPackage): ManagedPackage {
  return {
    id: p.id,
    name: p.display_name,
    nameEnglish: p.name?.en ?? p.display_name,
    nameAfaanOromoo: p.name?.om ?? '',
    nameAmharic: p.name?.am ?? '',
    tagline: p.tagline ?? '',
    price: Number(p.price_birr),
    priceDisplay: p.price_display ?? '',
    depositAmount: p.deposit_display ?? '',
    badge: p.badge,
    status: p.status === 'active' ? 'active' : 'hidden',
    category: p.category,
    categoryLabel: p.category_label ?? '',
    daysCoverage: p.days_coverage ?? '',
    team: p.team ?? '',
    image: p.image ?? '',
    features: p.features ?? [],
    deliverables: p.deliverables ?? [],
    idealFor: p.ideal_for ?? '',
    order: p.sort_order,
    deletedAt: p.deleted_at
  };
}

function packageToApi(p: ManagedPackage): Record<string, unknown> {
  return {
    display_name: p.name,
    name: { en: p.nameEnglish || p.name, om: p.nameAfaanOromoo || '', am: p.nameAmharic || '' },
    tagline: p.tagline,
    price_birr: p.price,
    price_display: p.priceDisplay,
    deposit_display: p.depositAmount,
    badge: p.badge,
    status: p.status,
    category: p.category,
    category_label: p.categoryLabel,
    days_coverage: p.daysCoverage,
    team: p.team,
    image: p.image,
    features: p.features,
    deliverables: p.deliverables,
    ideal_for: p.idealFor
  };
}

interface ApiGalleryItem {
  id: string;
  category: string;
  type: 'image' | 'video_link';
  url: string;
  video_embed_url: string | null;
  title: string;
  caption: I18n | null;
  description: string | null;
  description_i18n: I18n | null;
  is_featured: boolean;
  is_visible: boolean;
  sort_order: number;
  created_at: string;
  deleted_at: string | null;
}

const capitalize = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

function galleryFromApi(g: ApiGalleryItem): ManagedGalleryItem {
  return {
    id: g.id,
    title: g.title,
    titleEnglish: g.caption?.en ?? undefined,
    titleAfaanOromoo: g.caption?.om ?? undefined,
    titleAmharic: g.caption?.am ?? undefined,
    description: g.description ?? '',
    descriptionEnglish: g.description_i18n?.en ?? undefined,
    descriptionAfaanOromoo: g.description_i18n?.om ?? undefined,
    descriptionAmharic: g.description_i18n?.am ?? undefined,
    category: capitalize(g.category) as GalleryCategory,
    type: g.type === 'video_link' ? 'video' : 'image',
    url: g.url,
    videoEmbedUrl: g.video_embed_url ?? undefined,
    featured: g.is_featured,
    status: g.is_visible ? 'active' : 'hidden',
    order: g.sort_order,
    createdAt: g.created_at,
    deletedAt: g.deleted_at
  };
}

/** Maps the UI fields present in `item` to API fields (for partial updates too). */
function galleryToApi(item: Partial<ManagedGalleryItem>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (item.id !== undefined) out.id = item.id;
  if (item.title !== undefined) {
    out.title = item.title;
    out.caption = { en: item.titleEnglish ?? item.title, om: item.titleAfaanOromoo ?? '', am: item.titleAmharic ?? '' };
  }
  if (item.description !== undefined) {
    out.description = item.description;
    out.description_i18n = {
      en: item.descriptionEnglish ?? item.description,
      om: item.descriptionAfaanOromoo ?? '',
      am: item.descriptionAmharic ?? ''
    };
  }
  if (item.category !== undefined) out.category = item.category.toLowerCase();
  if (item.type !== undefined) out.type = item.type === 'video' ? 'video_link' : 'image';
  if (item.url !== undefined) out.url = item.url;
  if (item.videoEmbedUrl !== undefined) out.video_embed_url = item.videoEmbedUrl || null;
  if (item.featured !== undefined) out.is_featured = item.featured;
  if (item.status !== undefined) out.is_visible = item.status === 'active';
  return out;
}

interface ApiActivity {
  id: string;
  title: string;
  category: ActivityLogItem['category'];
  details: string;
  created_at: string;
}

// ==========================================
// 4. STORES
// ==========================================

const sortByOrder = <T extends { order: number }>(items: T[]) => [...items].sort((a, b) => a.order - b.order);

/** Staff logins may not read admin catalogs; they quietly get the public view instead of an error. */
const isForbidden = (err: unknown) => err instanceof ApiError && err.status === 403;

/** Gallery management and the activity log are owner only: other logins don't ask for them. */
const isOwnerSession = () => {
  if (!hasAdminSession()) return false;
  try {
    return JSON.parse(localStorage.getItem('adminUser') ?? 'null')?.role === 'Studio Owner';
  } catch {
    return false;
  }
};

const packagesStore = createApiStore<ManagedPackage[]>(INITIAL_PACKAGES, async () => {
  const publicRows = () => apiRequest<ApiPackage[]>('/api/public/packages', { auth: false });
  const rows = hasAdminSession()
    ? await apiRequest<ApiPackage[]>('/api/admin/packages?includeDeleted=true').catch((err) => (isForbidden(err) ? publicRows() : Promise.reject(err)))
    : await publicRows();
  return sortByOrder(rows.map(packageFromApi));
});

const galleryStore = createApiStore<ManagedGalleryItem[]>(INITIAL_GALLERY, async () =>
  isOwnerSession()
    ? apiRequest<ApiGalleryItem[]>('/api/admin/gallery')
        .then((rows) => sortByOrder(rows.map(galleryFromApi)))
        .catch((err) => (isForbidden(err) ? INITIAL_GALLERY : Promise.reject(err)))
    : INITIAL_GALLERY
);

// Entries hidden with "Clear" are only hidden in this browser; the audit log itself is append-only.
const ACTIVITY_CLEARED_KEY = 'hawi_activity_cleared_at';

const activityStore = createApiStore<ActivityLogItem[]>(NO_LOGS, async () => {
  if (!isOwnerSession()) return NO_LOGS;
  const clearedAt = localStorage.getItem(ACTIVITY_CLEARED_KEY) ?? '';
  const rows = await apiRequest<ApiActivity[]>('/api/admin/activity-log?limit=100').catch((err) => (isForbidden(err) ? [] : Promise.reject(err)));
  return rows
    .filter((r) => r.created_at > clearedAt)
    .map((r) => ({ id: r.id, action: r.title, category: r.category, details: r.details, timestamp: r.created_at }));
});

// Every successful save adds audit entries on the server; refresh the log shortly after.
if (typeof window !== 'undefined') {
  let timer: ReturnType<typeof setTimeout> | undefined;
  window.addEventListener(DATA_CHANGED_EVENT, () => {
    clearTimeout(timer);
    timer = setTimeout(() => void activityStore.reload(), 400);
  });
}

const replaceById = <T extends { id: string }>(list: T[], item: T) => list.map((x) => (x.id === item.id ? item : x));

// ==========================================
// 5. PACKAGES OPERATIONS
// ==========================================

export const subscribeManagedPackages = packagesStore.subscribe;
export const getManagedPackages = packagesStore.getSnapshot;

export function saveManagedPackage(pkg: Omit<ManagedPackage, 'order'> & { order?: number }): ManagedPackage {
  const current = getManagedPackages();
  const exists = current.some((p) => p.id === pkg.id);
  const fullPkg: ManagedPackage = {
    ...pkg,
    nameEnglish: pkg.nameEnglish || pkg.name,
    nameAfaanOromoo: pkg.nameAfaanOromoo || '',
    nameAmharic: pkg.nameAmharic || '',
    order: pkg.order !== undefined ? pkg.order : current.length
  };

  packagesStore.mutate(
    (list) => (exists ? replaceById(list, fullPkg) : [...list, fullPkg]),
    () =>
      exists
        ? apiRequest<ApiPackage>(`/api/admin/packages/${encodeURIComponent(pkg.id)}`, { method: 'PATCH', body: packageToApi(fullPkg) })
        : apiRequest<ApiPackage>('/api/admin/packages', { method: 'POST', body: { id: fullPkg.id, ...packageToApi(fullPkg) } }),
    (saved, list) => replaceById(list, packageFromApi(saved))
  );
  return fullPkg;
}

export function duplicateManagedPackage(id: string): ManagedPackage | null {
  const current = getManagedPackages();
  const source = current.find((p) => p.id === id);
  if (!source) return null;

  const newId = `${source.id}-copy-${Date.now().toString(36).slice(-4)}`;
  const duplicate: ManagedPackage = {
    ...source,
    id: newId,
    name: `${source.name} (Copy)`,
    nameEnglish: `${source.nameEnglish || source.name} (Copy)`,
    nameAfaanOromoo: source.nameAfaanOromoo ? `${source.nameAfaanOromoo} (Garagalcha)` : '',
    nameAmharic: source.nameAmharic ? `${source.nameAmharic} (ቅጅ)` : '',
    order: current.length,
    status: 'active',
    deletedAt: null
  };

  packagesStore.mutate(
    (list) => [...list, duplicate],
    () => apiRequest<ApiPackage>(`/api/admin/packages/${encodeURIComponent(id)}`, { method: 'PATCH', body: { action: 'duplicate', newId } }),
    (saved, list) => replaceById(list, packageFromApi(saved))
  );
  return duplicate;
}

export function togglePackageStatus(id: string): ItemStatus {
  const target = getManagedPackages().find((p) => p.id === id);
  const newStatus: ItemStatus = target && target.status === 'active' ? 'hidden' : 'active';
  packagesStore.mutate(
    (list) => list.map((p) => (p.id === id ? { ...p, status: newStatus } : p)),
    () => apiRequest(`/api/admin/packages/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status: newStatus } })
  );
  return newStatus;
}

export function reorderPackages(orderedIds: string[]): ManagedPackage[] {
  const map = new Map(getManagedPackages().map((p) => [p.id, p]));
  const updated: ManagedPackage[] = [];
  orderedIds.forEach((id, idx) => {
    const item = map.get(id);
    if (item) {
      updated.push({ ...item, order: idx });
      map.delete(id);
    }
  });
  // Append remaining that were not in orderedIds
  map.forEach((item) => {
    updated.push({ ...item, order: updated.length });
  });

  packagesStore.mutate(
    () => updated,
    () => apiRequest('/api/admin/packages', { method: 'PATCH', body: { action: 'reorder', orderedIds: updated.map((p) => p.id) } })
  );
  return updated;
}

export function movePackageToTrash(id: string): { success: boolean; hasBookings?: boolean; bookingCount?: number } {
  const bookingCount = getBookings().filter((b) => b.packageId === id).length;
  if (!getManagedPackages().some((p) => p.id === id)) return { success: false };

  const deletedAt = new Date().toISOString();
  packagesStore.mutate(
    (list) => list.map((p) => (p.id === id ? { ...p, deletedAt } : p)),
    () => apiRequest(`/api/admin/packages/${encodeURIComponent(id)}`, { method: 'DELETE' })
  );
  return { success: true, hasBookings: bookingCount > 0, bookingCount };
}

export function restorePackageFromTrash(id: string): boolean {
  if (!getManagedPackages().some((p) => p.id === id)) return false;
  packagesStore.mutate(
    (list) => list.map((p) => (p.id === id ? { ...p, deletedAt: null } : p)),
    () => apiRequest(`/api/admin/packages/${encodeURIComponent(id)}`, { method: 'PATCH', body: { action: 'restore' } })
  );
  return true;
}

/** Fails on the server (and is rolled back) while bookings still reference the package. */
export function permanentlyDeletePackage(id: string): boolean {
  if (!getManagedPackages().some((p) => p.id === id)) return false;
  packagesStore.mutate(
    (list) => list.filter((p) => p.id !== id),
    () => apiRequest(`/api/admin/packages/${encodeURIComponent(id)}?permanent=true`, { method: 'DELETE' })
  );
  return true;
}

/** Packages that still have bookings stay in the trash. */
export function emptyPackagesTrash(): number {
  const withBookings = new Set(getBookings().map((b) => b.packageId));
  const purgeable = getManagedPackages().filter((p) => p.deletedAt && !withBookings.has(p.id));
  const ids = new Set(purgeable.map((p) => p.id));
  packagesStore.mutate(
    (list) => list.filter((p) => !ids.has(p.id)),
    () => apiRequest('/api/admin/packages', { method: 'PATCH', body: { action: 'empty_trash' } })
  );
  return purgeable.length;
}

// Convert ManagedPackage to public WeddingPackage compatibility
export function toPublicWeddingPackage(pkg: ManagedPackage): WeddingPackage {
  return {
    id: pkg.id,
    name: pkg.name,
    nameEnglish: pkg.nameEnglish || undefined,
    nameAfaanOromoo: pkg.nameAfaanOromoo || undefined,
    nameAmharic: pkg.nameAmharic || undefined,
    tagline: pkg.tagline,
    price: pkg.price,
    priceDisplay: pkg.priceDisplay,
    depositAmount: pkg.depositAmount,
    isSpecial: pkg.badge === 'special',
    popular: pkg.badge === 'popular',
    category: pkg.category,
    categoryLabel: pkg.categoryLabel,
    daysCoverage: pkg.daysCoverage,
    team: pkg.team,
    image: pkg.image,
    features: pkg.features,
    deliverables: pkg.deliverables,
    idealFor: pkg.idealFor
  };
}

// ==========================================
// 6. GALLERY OPERATIONS
// ==========================================

export const subscribeManagedGallery = galleryStore.subscribe;
export const getManagedGallery = galleryStore.getSnapshot;

const newGalleryId = (suffix = '') =>
  `gal-${Date.now().toString(36)}${suffix}-${Math.random().toString(36).substring(2, 6)}`;

export function addGalleryItem(item: Omit<ManagedGalleryItem, 'id' | 'order' | 'createdAt'> & { id?: string; order?: number }): ManagedGalleryItem {
  const newItem: ManagedGalleryItem = {
    ...item,
    id: item.id || newGalleryId(),
    order: 0,
    createdAt: new Date().toISOString(),
    status: item.status || 'active',
    featured: item.featured ?? false,
    deletedAt: null
  };

  galleryStore.mutate(
    (list) => [newItem, ...list].map((it, idx) => ({ ...it, order: idx })),
    () => apiRequest<ApiGalleryItem>('/api/admin/gallery', { method: 'POST', body: galleryToApi(newItem) }),
    (saved, list) => replaceById(list, { ...galleryFromApi(saved), order: 0 })
  );
  return newItem;
}

export function addMultipleGalleryItems(newItems: Array<Omit<ManagedGalleryItem, 'id' | 'order' | 'createdAt'>>): ManagedGalleryItem[] {
  const created: ManagedGalleryItem[] = newItems.map((item, idx) => ({
    ...item,
    id: newGalleryId(`-${idx}`),
    order: idx,
    createdAt: new Date().toISOString(),
    status: item.status || 'active',
    featured: item.featured ?? false,
    deletedAt: null
  }));

  galleryStore.mutate(
    (list) => [...created, ...list].map((it, idx) => ({ ...it, order: idx })),
    () => apiRequest<ApiGalleryItem[]>('/api/admin/gallery', { method: 'POST', body: { items: created.map(galleryToApi) } }),
    (saved, list) => saved.reduce((acc, s) => {
      const existing = acc.find((x) => x.id === s.id);
      return replaceById(acc, { ...galleryFromApi(s), order: existing?.order ?? 0 });
    }, list)
  );
  return created;
}

export function updateGalleryItem(id: string, partial: Partial<ManagedGalleryItem>): ManagedGalleryItem | null {
  const existing = getManagedGallery().find((item) => item.id === id);
  if (!existing) return null;
  const updatedItem = { ...existing, ...partial };

  // Title/description edits carry their translations along.
  const changes: Partial<ManagedGalleryItem> = { ...partial };
  if (partial.title !== undefined || partial.titleEnglish !== undefined) {
    Object.assign(changes, { title: updatedItem.title, titleEnglish: updatedItem.titleEnglish, titleAfaanOromoo: updatedItem.titleAfaanOromoo, titleAmharic: updatedItem.titleAmharic });
  }
  if (partial.description !== undefined || partial.descriptionEnglish !== undefined) {
    Object.assign(changes, { description: updatedItem.description, descriptionEnglish: updatedItem.descriptionEnglish, descriptionAfaanOromoo: updatedItem.descriptionAfaanOromoo, descriptionAmharic: updatedItem.descriptionAmharic });
  }

  galleryStore.mutate(
    (list) => replaceById(list, updatedItem),
    () => apiRequest<ApiGalleryItem>(`/api/admin/gallery/${encodeURIComponent(id)}`, { method: 'PATCH', body: galleryToApi(changes) }),
    (saved, list) => replaceById(list, { ...galleryFromApi(saved), order: updatedItem.order })
  );
  return updatedItem;
}

export function toggleGalleryStatus(id: string): ItemStatus {
  const target = getManagedGallery().find((item) => item.id === id);
  const newStatus: ItemStatus = target && target.status === 'active' ? 'hidden' : 'active';
  updateGalleryItem(id, { status: newStatus });
  return newStatus;
}

export function reorderGallery(orderedIds: string[]): ManagedGalleryItem[] {
  const map = new Map(getManagedGallery().map((item) => [item.id, item]));
  const updated: ManagedGalleryItem[] = [];
  orderedIds.forEach((id, idx) => {
    const item = map.get(id);
    if (item) {
      updated.push({ ...item, order: idx });
      map.delete(id);
    }
  });
  map.forEach((item) => {
    updated.push({ ...item, order: updated.length });
  });

  galleryStore.mutate(
    () => updated,
    () => apiRequest('/api/admin/gallery', { method: 'PATCH', body: { action: 'reorder', orderedIds: updated.map((i) => i.id) } })
  );
  return updated;
}

/** Applies a bulk gallery action optimistically and on the server; returns the item count. */
function bulkGallery(ids: string[], body: Record<string, unknown>, change: (item: ManagedGalleryItem) => ManagedGalleryItem | null): number {
  if (ids.length === 0) return 0;
  const idSet = new Set(ids);
  galleryStore.mutate(
    (list) => list.flatMap((item) => {
      if (!idSet.has(item.id)) return [item];
      const next = change(item);
      return next ? [next] : [];
    }),
    () => apiRequest('/api/admin/gallery', { method: 'PATCH', body: { ...body, ids } })
  );
  return ids.length;
}

export function moveGalleryToTrash(ids: string[]): number {
  const now = new Date().toISOString();
  return bulkGallery(ids, { action: 'bulk_delete' }, (item) => ({ ...item, deletedAt: now }));
}

export function restoreGalleryFromTrash(ids: string[]): number {
  return bulkGallery(ids, { action: 'bulk_restore' }, (item) => ({ ...item, deletedAt: null }));
}

export function bulkUpdateGalleryCategory(ids: string[], category: GalleryCategory): number {
  return bulkGallery(ids, { action: 'bulk_move', targetCategory: category.toLowerCase() }, (item) => ({ ...item, category }));
}

export function bulkUpdateGalleryStatus(ids: string[], status: ItemStatus): number {
  return bulkGallery(ids, { action: status === 'hidden' ? 'bulk_hide' : 'bulk_show' }, (item) => ({ ...item, status }));
}

export function permanentlyDeleteGallery(ids: string[]): number {
  return bulkGallery(ids, { action: 'bulk_purge' }, () => null);
}

export function emptyGalleryTrash(): number {
  const trashed = getManagedGallery().filter((item) => item.deletedAt);
  galleryStore.mutate(
    (list) => list.filter((item) => !item.deletedAt),
    () => apiRequest('/api/admin/gallery', { method: 'PATCH', body: { action: 'empty_trash' } })
  );
  return trashed.length;
}

// ==========================================
// 7. ACTIVITY LOG
// ==========================================

export const subscribeActivityLogs = activityStore.subscribe;
export const getActivityLogs = activityStore.getSnapshot;

/** Hides current entries in this browser. The server-side audit log cannot be deleted. */
export function clearActivityLogs(): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(ACTIVITY_CLEARED_KEY, new Date().toISOString());
  activityStore.set(NO_LOGS);
}

// ==========================================
// 8. UTILITIES: IMAGE RESIZE, VIDEO EMBED, TRASH DAYS
// ==========================================

export function calculateTrashDaysLeft(deletedAt?: string | null): number {
  if (!deletedAt) return 30;
  const deletedTime = new Date(deletedAt).getTime();
  const now = Date.now();
  const diffDays = Math.floor((now - deletedTime) / (1000 * 60 * 60 * 24));
  return Math.max(0, 30 - diffDays);
}

export function parseVideoLink(rawUrl: string): { embedUrl: string; isVideo: boolean; provider: string } {
  const url = rawUrl.trim();
  if (!url) return { embedUrl: '', isVideo: false, provider: '' };

  // YouTube match: watch?v= or youtu.be/ or /embed/
  const ytMatch = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/i);
  if (ytMatch && ytMatch[1]) {
    return {
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytMatch[1]}?autoplay=0&rel=0`,
      isVideo: true,
      provider: 'YouTube'
    };
  }

  // Vimeo match: vimeo.com/123456789
  const vimeoMatch = url.match(/vimeo\.com\/(?:channels\/(?:\w+\/)?|groups\/([^/]*)\/videos\/|album\/(\d+)\/video\/|video\/|)(\d+)/i);
  if (vimeoMatch && vimeoMatch[3]) {
    return {
      embedUrl: `https://player.vimeo.com/video/${vimeoMatch[3]}`,
      isVideo: true,
      provider: 'Vimeo'
    };
  }

  // Direct MP4/WebM video
  if (url.match(/\.(mp4|webm|ogg|mov)(\?.*)?$/i)) {
    return {
      embedUrl: url,
      isVideo: true,
      provider: 'Direct Video'
    };
  }

  return { embedUrl: url, isVideo: false, provider: 'Web Link' };
}

/**
 * Resizes an image file to max dimensions while maintaining aspect ratio,
 * compressing to JPEG format (~100-250KB) so localStorage doesn't overflow.
 */
export function resizeImageFile(file: File, maxWidth = 1600, maxHeight = 1600, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    // Validate file size and type
    const validTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type)) {
      return reject(new Error('Invalid format. Please upload JPG, PNG, or WEBP images only.'));
    }
    if (file.size > 10 * 1024 * 1024) {
      return reject(new Error('File exceeds 10MB maximum limit.'));
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;

        if (width > maxWidth || height > maxHeight) {
          if (width / height > maxWidth / maxHeight) {
            height = Math.round((height * maxWidth) / width);
            width = maxWidth;
          } else {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }

        // Draw image onto canvas
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);

        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Failed to decode image data.'));
      img.src = e.target?.result as string;
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

// React Hook Wrappers
export function useManagedPackages() {
  return useSyncExternalStore(subscribeManagedPackages, getManagedPackages, () => INITIAL_PACKAGES);
}

export function useManagedGallery() {
  return useSyncExternalStore(subscribeManagedGallery, getManagedGallery, () => INITIAL_GALLERY);
}

export function useActivityLogs() {
  return useSyncExternalStore(subscribeActivityLogs, getActivityLogs, () => NO_LOGS);
}
