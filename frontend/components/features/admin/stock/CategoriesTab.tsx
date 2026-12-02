import React, { useEffect, useState } from 'react';
import { ArrowLeft, Boxes, FolderOpen, Pencil, Plus, Search, ShoppingCart, SlidersHorizontal, LayoutGrid, Table as TableIcon } from 'lucide-react';
import { notifyDataChanged } from '@/lib/api-client';
import { ADJUSTMENTS, Category, Product, ProductDetail, Purchase, qty, StockMeta, StockStatus, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { cardClass, ConfirmDialog, Dialog, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { MovementPill, QtyChange, StockPill } from './parts';
import { tabButton } from './hooks';

type Open = { kind: 'category'; id: number } | { kind: 'all' } | null;

const newRequestId = () => crypto.randomUUID();

/**
 * Stock Management → Categories. Categories as cards; open one to see its products and add a
 * New Product, which is filed in that category automatically.
 */
export default function CategoriesTab({ meta, focusProductId, onFocusDone, onToast, productsOnly = false }: {
  meta: StockMeta | null;
  focusProductId: number | null;
  /** Called when the product opened from elsewhere (Overview, History) is closed. */
  onFocusDone?: () => void;
  onToast: (m: string) => void;
  /** Products section: every product, with New Product (choose the category in the form). */
  productsOnly?: boolean;
}) {
  const [categories, setCategories] = useState<Category[] | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [open, setOpen] = useState<Open>(productsOnly ? { kind: 'all' } : null);
  const [editingCategory, setEditingCategory] = useState<Category | 'new' | null>(null);
  const [focusId, setFocusId] = useState<number | null>(focusProductId);

  useEffect(() => {
    let alive = true;
    stockApi.categories().then((c) => { if (alive) { setCategories(c); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load categories.'));
    return () => { alive = false; };
  }, [reloadKey]);

  const reload = () => { setReloadKey((k) => k + 1); notifyDataChanged(); };
  const current = open?.kind === 'category' ? categories?.find((c) => c.id === open.id) ?? null : null;

  if (open && categories && (open.kind === 'all' || current)) {
    return (
      <>
        <CategoryProducts
          category={current}
          categories={categories}
          meta={meta}
          onBack={productsOnly ? undefined : () => setOpen(null)}
          onEditCategory={(c) => setEditingCategory(c)}
          onChanged={(m) => { reload(); if (m) onToast(m); }}
        />
        {focusId !== null && <ProductDetailDialog id={focusId} meta={meta} onClose={() => { setFocusId(null); onFocusDone?.(); }} onChanged={(m) => { reload(); onToast(m); }} />}
        {editingCategory && editingCategory !== 'new' && (
          <CategoryForm existing={editingCategory} onClose={() => setEditingCategory(null)} onSaved={(c) => { setEditingCategory(null); reload(); onToast(`${c.name} saved.`); }} />
        )}
      </>
    );
  }

  const totals = (categories ?? []).reduce((t, c) => ({ products: t.products + c.activeProducts, value: t.value + c.value, out: t.out + c.outOfStock }), { products: 0, value: 0, out: 0 });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs text-[var(--text-muted)] flex-1 min-w-48">Open a category to see its products and add new ones.</p>
        <button type="button" className={goldButton} onClick={() => setEditingCategory('new')}><Plus className="w-4 h-4" /> New category</button>
      </div>
      <ErrorBox message={error} />
      {!categories ? <Spinner /> : (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          <button type="button" onClick={() => setOpen({ kind: 'all' })} className={`${cardClass} p-4 text-left hover:border-[var(--gold)]/50 transition-colors`}>
            <div className="flex items-center gap-2 font-serif font-bold text-[var(--text)]"><Boxes className="w-4 h-4 text-[var(--gold)]" /> All products</div>
            <p className="text-xs text-[var(--text-muted)] mt-1">Search every product in every category</p>
            <p className="text-xs mt-3"><strong>{totals.products}</strong> product{totals.products === 1 ? '' : 's'} · {birr(totals.value)}{totals.out ? ` · ${totals.out} out of stock` : ''}</p>
          </button>
          {categories.map((c) => (
            <div key={c.id} className={`${cardClass} p-4 flex flex-col gap-2 ${c.isActive ? '' : 'opacity-70'}`}>
              <button type="button" onClick={() => setOpen({ kind: 'category', id: c.id })} className="text-left flex-1 group">
                <div className="flex items-start justify-between gap-2">
                  <span className="flex items-center gap-2 font-serif font-bold text-[var(--text)] group-hover:text-[var(--gold-text)]"><FolderOpen className="w-4 h-4 text-[var(--gold)] shrink-0" /> {c.name}</span>
                  {!c.isActive && <span className="px-2 py-0.5 rounded-full border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)] shrink-0">Switched off</span>}
                </div>
                {c.description && <p className="text-xs text-[var(--text-muted)] mt-1 line-clamp-2">{c.description}</p>}
                <p className="text-xs mt-3">
                  <strong>{c.activeProducts}</strong> product{c.activeProducts === 1 ? '' : 's'} · {birr(c.value)}
                  {c.outOfStock > 0 && <span className="text-red-600 dark:text-red-400"> · {c.outOfStock} out of stock</span>}
                </p>
              </button>
              <div className="flex gap-2 pt-1 border-t border-[var(--border)]">
                <button type="button" className="text-[11px] font-semibold text-[var(--gold-text)] pt-2" onClick={() => setOpen({ kind: 'category', id: c.id })}>Open</button>
                <button type="button" className="text-[11px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)] pt-2" onClick={() => setEditingCategory(c)}>Edit</button>
              </div>
            </div>
          ))}
        </div>
      )}
      {categories && categories.length === 0 && <div className={cardClass}><EmptyState icon={FolderOpen} title="No categories yet" hint="Create your first category, then add products to it." /></div>}

      {editingCategory && (
        <CategoryForm
          existing={editingCategory === 'new' ? null : editingCategory}
          onClose={() => setEditingCategory(null)}
          onSaved={(c, created) => {
            setEditingCategory(null);
            reload();
            onToast(created ? `Category ${c.name} created.` : `${c.name} saved.`);
            if (created) setOpen({ kind: 'category', id: c.id });
          }}
        />
      )}
      {focusId !== null && <ProductDetailDialog id={focusId} meta={meta} onClose={() => { setFocusId(null); onFocusDone?.(); }} onChanged={(m) => { reload(); onToast(m); }} />}
    </div>
  );
}

function CategoryForm({ existing, onClose, onSaved }: { existing: Category | null; onClose: () => void; onSaved: (c: Category, created: boolean) => void }) {
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [active, setActive] = useState(existing?.isActive ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Enter the category name.');
    setSaving(true);
    try {
      const body = { name: name.trim(), description: description.trim() || null };
      onSaved(existing ? await stockApi.updateCategory(existing.id, { ...body, isActive: active }) : await stockApi.createCategory(body), !existing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the category.');
      setSaving(false);
    }
  };

  return (
    <Dialog title={existing ? `Edit ${existing.name}` : 'New category'} onClose={onClose} labelledBy="category-form-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="cf-name">Category name</label>
          <input id="cf-name" className={inputClass} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Makeup Products" autoFocus />
        </div>
        <div>
          <label className={labelClass} htmlFor="cf-desc">Description (optional)</label>
          <input id="cf-desc" className={inputClass} maxLength={255} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        {existing && (
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" className="mt-0.5" checked={active} onChange={(e) => setActive(e.target.checked)} />
            <span>Active<span className="block text-[var(--text-muted)]">Switched-off categories keep their products and history but take no new products.</span></span>
          </label>
        )}
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : existing ? 'Save' : 'Create category'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** One category's products (or all products), with search, stock filter and New Product. */
function CategoryProducts({ category, categories, meta, onBack, onEditCategory, onChanged }: {
  category: Category | null;
  categories: Category[];
  meta: StockMeta | null;
  onBack?: () => void;
  onEditCategory: (c: Category) => void;
  onChanged: (message?: string) => void;
}) {
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [stockStatus, setStockStatus] = useState<StockStatus | ''>('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: Product[]; total: number; lastPage: number } | null>(null);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<number | null>(null);
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');
  const [adjustingProduct, setAdjustingProduct] = useState<Product | null>(null);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [purchasingProduct, setPurchasingProduct] = useState<Product | null>(null);

  useEffect(() => {
    const t = window.setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    let alive = true;
    stockApi.products({ search: query, categoryId: category?.id, stockStatus, status, page, perPage: 25 })
      .then((r) => { if (alive) { setData({ rows: r.data, total: r.meta.total, lastPage: r.meta.lastPage }); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load products.'));
    return () => { alive = false; };
  }, [category?.id, query, stockStatus, status, page, reloadKey]);

  const changed = (m?: string) => { setReloadKey((k) => k + 1); onChanged(m); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start gap-3">
        {onBack && <button type="button" className={plainButton} onClick={onBack} aria-label="Back to categories"><ArrowLeft className="w-4 h-4" /> Categories</button>}
        <div className="flex-1 min-w-48">
          <h2 className="font-serif text-xl font-bold text-[var(--text)] flex items-center gap-2">
            {category ? category.name : 'All products'}
            {category && !category.isActive && <span className="px-2 py-0.5 rounded-full border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)]">Switched off</span>}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {category?.description ? `${category.description} · ` : ''}
            {data ? `${data.total} product${data.total === 1 ? '' : 's'}` : ''}{category ? ` · ${birr(category.value)} in stock` : ''}
          </p>
        </div>
        {category && <button type="button" className={plainButton} onClick={() => onEditCategory(category)}><Pencil className="w-3.5 h-3.5" /> Edit category</button>}
        {category ? (
          <button type="button" className={goldButton} onClick={() => setAdding(true)} disabled={!category.isActive || !meta} title={category.isActive ? undefined : 'Switch the category on to add products'}>
            <Plus className="w-4 h-4" /> New Product
          </button>
        ) : (
          <button type="button" className={goldButton} onClick={() => setAdding(true)} disabled={!meta || !categories.some((c) => c.isActive)} title={categories.some((c) => c.isActive) ? undefined : 'Create a category first'}>
            <Plus className="w-4 h-4" /> New Product
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-48 max-w-sm">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input className={`${inputClass} pl-9`} placeholder="Search products" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
        </div>
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]" role="tablist" aria-label="Stock status">
          {([['', 'All'], ['in_stock', 'In stock'], ['low_stock', 'Low'], ['out_of_stock', 'Out of stock']] as Array<[StockStatus | '', string]>).map(([id, label]) => (
            <button key={id || 'all'} type="button" role="tab" aria-selected={stockStatus === id} className={tabButton(stockStatus === id)} onClick={() => { setStockStatus(id); setPage(1); }}>{label}</button>
          ))}
        </div>
        <select className={`${inputClass} w-auto`} value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPage(1); }} aria-label="Product status">
          <option value="active">Active products</option>
          <option value="inactive">Deactivated</option>
          <option value="all">All</option>
        </select>
        <div className="flex gap-1 p-1 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
          <button 
            type="button" 
            onClick={() => setViewMode('cards')} 
            className={`px-2.5 py-1.5 rounded-lg transition-colors ${viewMode === 'cards' ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
            aria-label="Card view"
            title="Card view"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button 
            type="button" 
            onClick={() => setViewMode('table')} 
            className={`px-2.5 py-1.5 rounded-lg transition-colors ${viewMode === 'table' ? 'bg-[var(--gold)] text-black' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
            aria-label="Table view"
            title="Table view"
          >
            <TableIcon className="w-4 h-4" />
          </button>
        </div>
      </div>

      <ErrorBox message={error} />
      <div className={`${cardClass} overflow-hidden`}>
        {!data ? <Spinner /> : data.rows.length === 0 ? (
          <EmptyState icon={Boxes} title={query || stockStatus ? 'No product matches' : 'No products in this category yet'} hint={category ? 'Use New Product to register the first one.' : 'Use New Product to register one (choose its category in the form).'} />
        ) : viewMode === 'cards' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 p-4">
            {data.rows.map((p) => (
              <div 
                key={p.id} 
                className="bg-[var(--card)] border border-[var(--border)] rounded-xl p-4 hover:border-[var(--gold)] transition-colors"
              >
                <div className="flex items-start justify-between mb-3 cursor-pointer" onClick={() => setOpenId(p.id)}>
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-sm text-[var(--text)] truncate">{p.name}</h3>
                    {p.status === 'inactive' && <span className="text-[10px] font-bold text-[var(--text-muted)]">(deactivated)</span>}
                    {!category && p.category && (
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">{p.category.name}</p>
                    )}
                  </div>
                  <StockPill status={p.stockStatus} />
                </div>
                
                <div className="cursor-pointer" onClick={() => setOpenId(p.id)}>
                  {p.description && (
                    <p className="text-xs text-[var(--text-muted)] mb-3 line-clamp-2">{p.description}</p>
                  )}
                  
                  <div className="space-y-2 mb-3">
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[var(--text-muted)]">In Stock</span>
                      <span className="font-mono font-semibold text-sm tabular-nums">
                        {qty(p.quantity)} <span className="font-sans font-normal text-[var(--text-muted)]">{p.amountUnit}</span>
                      </span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[var(--text-muted)]">Last Price</span>
                      <span className="font-mono text-sm tabular-nums">{p.purchasePrice > 0 ? birr(p.purchasePrice) : '—'}</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-xs text-[var(--text-muted)]">Total Value</span>
                      <span className="font-mono font-semibold text-sm tabular-nums">{birr(p.value)}</span>
                    </div>
                  </div>
                </div>
                
                <div className="flex gap-2 pt-3 border-t border-[var(--border)]">
                  <button 
                    type="button" 
                    className={`${plainButton} flex-1`}
                    onClick={(e) => { e.stopPropagation(); setPurchasingProduct(p); }} 
                    aria-label={`Purchase ${p.name}`}
                  >
                    <ShoppingCart className="w-3.5 h-3.5" /> Purchase
                  </button>
                  <button 
                    type="button" 
                    className={`${plainButton} flex-1`}
                    onClick={(e) => { e.stopPropagation(); setEditingProduct(p); }} 
                    disabled={!meta} 
                    aria-label={`Edit ${p.name}`}
                  >
                    <Pencil className="w-3.5 h-3.5" /> Edit
                  </button>
                  {p.status === 'active' && (
                    <button 
                      type="button" 
                      className={`${plainButton} flex-1`}
                      onClick={(e) => { e.stopPropagation(); setAdjustingProduct(p); }} 
                      aria-label={`Adjust ${p.name}`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5" /> Adjust
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="text-left py-2.5 px-4">Product</th>
                  {!category && <th className="text-left py-2.5 px-4">Category</th>}
                  <th className="text-right py-2.5 px-4">In stock</th>
                  <th className="text-left py-2.5 px-4">Status</th>
                  <th className="text-right py-2.5 px-4">Last purchase price</th>
                  <th className="text-right py-2.5 px-4">Value</th>
                  <th className="py-2.5 px-4"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.rows.map((p) => (
                  <tr key={p.id} className="hover:bg-[var(--card-subtle)] cursor-pointer" onClick={() => setOpenId(p.id)}>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-[var(--text)]">{p.name}{p.status === 'inactive' && <span className="ml-1.5 text-[10px] font-bold text-[var(--text-muted)]">(deactivated)</span>}</div>
                      {p.description && <div className="text-[var(--text-muted)] max-w-72 truncate">{p.description}</div>}
                    </td>
                    {!category && <td className="py-2.5 px-4">{p.category?.name}</td>}
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">{qty(p.quantity)} <span className="font-sans font-normal text-[var(--text-muted)]">{p.amountUnit}</span></td>
                    <td className="py-2.5 px-4">
                      <StockPill status={p.stockStatus} />
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{p.purchasePrice > 0 ? birr(p.purchasePrice) : '—'}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{birr(p.value)}</td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="flex justify-end gap-1">
                        <button type="button" className={plainButton} onClick={(e) => { e.stopPropagation(); setEditingProduct(p); }} disabled={!meta} aria-label={`Edit ${p.name}`}>
                          <Pencil className="w-3.5 h-3.5" /> Edit
                        </button>
                        {p.status === 'active' && (
                          <button type="button" className={plainButton} onClick={(e) => { e.stopPropagation(); setAdjustingProduct(p); }} aria-label={`Adjust ${p.name}`}>
                            <SlidersHorizontal className="w-3.5 h-3.5" /> Adjust
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {data && data.lastPage > 1 && (
        <div className="flex items-center justify-center gap-2 text-xs">
          <button type="button" className={plainButton} disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="text-[var(--text-muted)]">Page {page} of {data.lastPage}</span>
          <button type="button" className={plainButton} disabled={page >= data.lastPage} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      )}

      {adding && meta && (
        <NewProductForm category={category} categories={categories} meta={meta} onClose={() => setAdding(false)} onSaved={(p) => {
          setAdding(false);
          changed(`${p.name} registered in ${p.category?.name ?? 'its category'}. Record a New Purchase to add stock (or Adjust → Physical count for what is already on the shelf).`);
        }} />
      )}
      {openId !== null && <ProductDetailDialog id={openId} meta={meta} onClose={() => setOpenId(null)} onChanged={(m) => changed(m)} />}
      {editingProduct && meta && (
        <EditProductForm product={editingProduct} meta={meta} onClose={() => setEditingProduct(null)} onSaved={(saved) => { setEditingProduct(null); changed(`${saved.name} saved.`); }} />
      )}
      {adjustingProduct && (
        <Dialog title={`Adjust ${adjustingProduct.name}`} subtitle="Damaged, wasted, lost, or a physical count. Stock never goes below zero." onClose={() => setAdjustingProduct(null)} labelledBy="adjust-title">
          <AdjustForm product={adjustingProduct} onCancel={() => setAdjustingProduct(null)} onSaved={(m) => { setAdjustingProduct(null); changed(m); }} />
        </Dialog>
      )}
      {purchasingProduct && (
        <QuickPurchaseForm 
          product={purchasingProduct} 
          onClose={() => setPurchasingProduct(null)} 
          onSaved={(p) => { 
            setPurchasingProduct(null); 
            changed(`${p.items[0]?.productName ?? 'Product'} purchased. ${qty(p.items[0]?.quantity ?? 0)} added to stock.`); 
          }} 
        />
      )}
    </div>
  );
}

/**
 * New Product: category, name, unit and an optional description. No price or quantity here: those come with
 * each purchase (Stock Purchases → New Purchase). Opened inside a category it goes there; opened from Products,
 * the category is chosen in the form.
 */
function NewProductForm({ category, categories, meta, onClose, onSaved }: { category: Category | null; categories: Category[]; meta: StockMeta; onClose: () => void; onSaved: (p: Product) => void }) {
  const activeCategories = categories.filter((c) => c.isActive);
  const [categoryId, setCategoryId] = useState(String(category?.id ?? ''));
  const [name, setName] = useState('');
  const [amountUnit, setAmountUnit] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!categoryId) return setError('Choose the category.');
    if (!name.trim()) return setError('Enter the product name.');
    if (!amountUnit.trim()) return setError('Enter the unit (e.g. Bottles, Pieces, Kg).');
    setSaving(true);
    try {
      onSaved(await stockApi.createProduct({ name: name.trim(), categoryId: Number(categoryId), amountUnit: amountUnit.trim(), description: description.trim() || null }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add the product.');
      setSaving(false);
    }
  };

  return (
    <Dialog title="New Product" subtitle={`${category ? `Category: ${category.name} · ` : ''}Price and quantity are recorded later, with each purchase.`} onClose={onClose} labelledBy="new-product-title">
      <form onSubmit={submit} className="space-y-3">
        {!category && (
          <div>
            <label className={labelClass} htmlFor="np-cat">Category <span className="text-red-600" aria-hidden="true">*</span></label>
            <select id="np-cat" className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)} autoFocus>
              <option value="">Choose a category…</option>
              {activeCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className={labelClass} htmlFor="np-name">Product name <span className="text-red-600" aria-hidden="true">*</span></label>
          <input id="np-name" className={inputClass} maxLength={255} required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Foundation" autoFocus={Boolean(category)} />
        </div>
        <div>
          <label className={labelClass} htmlFor="np-amount">Unit <span className="text-red-600" aria-hidden="true">*</span></label>
          <input id="np-amount" className={inputClass} maxLength={50} required list="stock-unit-options" value={amountUnit} onChange={(e) => setAmountUnit(e.target.value)} placeholder="e.g. Bottles, Pieces, Kg" />
          <UnitOptions units={meta.units} />
        </div>
        <div>
          <label className={labelClass} htmlFor="np-desc">Description (optional)</label>
          <textarea id="np-desc" className={`${inputClass} min-h-16`} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Adding…' : 'Add product'}</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Unit suggestions (any unit can still be typed). */
function UnitOptions({ units }: { units: string[] }) {
  return <datalist id="stock-unit-options">{units.map((u) => <option key={u} value={u} />)}</datalist>;
}

/** Edit: the same simple fields (the quantity changes only through purchases, distributions, returns or adjustments). */
function EditProductForm({ product, meta, onClose, onSaved }: { product: Product; meta: StockMeta; onClose: () => void; onSaved: (p: Product) => void }) {
  const [name, setName] = useState(product.name);
  const [categoryId, setCategoryId] = useState(String(product.category?.id ?? ''));
  const [amountUnit, setAmountUnit] = useState(product.amountUnit ?? '');
  const [description, setDescription] = useState(product.description ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!name.trim()) return setError('Enter the product name.');
    if (!amountUnit.trim()) return setError('Enter the unit.');
    setSaving(true);
    try {
      onSaved(await stockApi.updateProduct(product.id, { name: name.trim(), categoryId: Number(categoryId), amountUnit: amountUnit.trim(), description: description.trim() || null }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setSaving(false);
    }
  };

  return (
    <Dialog title={`Edit ${product.name}`} subtitle="To fix a wrong quantity: edit the purchase (Stock Purchases → Edit) or use Adjust → Physical count." onClose={onClose} labelledBy="edit-product-title">
      <form onSubmit={submit} className="space-y-3">
        <div>
          <label className={labelClass} htmlFor="ep-name">Product name</label>
          <input id="ep-name" className={inputClass} maxLength={255} value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="ep-cat">Category</label>
            <select id="ep-cat" className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              {meta.categories.filter((c) => c.isActive || String(c.id) === categoryId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <div>
            <label className={labelClass} htmlFor="ep-unit">Unit</label>
            <input id="ep-unit" className={inputClass} maxLength={50} list="stock-unit-options" value={amountUnit} onChange={(e) => setAmountUnit(e.target.value)} />
            <UnitOptions units={meta.units} />
          </div>
        </div>
        <div>
          <label className={labelClass} htmlFor="ep-desc">Description (optional)</label>
          <textarea id="ep-desc" className={`${inputClass} min-h-16`} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </div>
        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Dialog>
  );
}

function ProductDetailDialog({ id, meta, onClose, onChanged }: { id: number; meta: StockMeta | null; onClose: () => void; onChanged: (message: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [p, setP] = useState<ProductDetail | null>(null);
  const [error, setError] = useState('');
  const [adjusting, setAdjusting] = useState(false);
  const [confirmStatus, setConfirmStatus] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeTab, setActiveTab] = useState<'history' | 'purchases'>('history');

  useEffect(() => {
    stockApi.product(id).then(setP).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the product.'));
  }, [id, reloadKey]);

  const toggleStatus = async () => {
    if (!p) return;
    setBusy(true);
    try {
      await stockApi.updateProduct(p.id, { status: p.status === 'active' ? 'inactive' : 'active' });
      setConfirmStatus(false);
      setReloadKey((k) => k + 1);
      onChanged(p.status === 'active' ? `${p.name} deactivated. Its history is kept.` : `${p.name} is active again.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const tabButtonClass = (tab: 'history' | 'purchases') =>
    `px-4 py-2.5 text-sm font-medium transition-colors border-b-2 ${
      activeTab === tab
        ? 'border-[var(--gold)] text-[var(--gold-text)]'
        : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border)]'
    }`;

  return (
    <Dialog title={p?.name ?? 'Product'} subtitle={p ? p.category?.name ?? '' : undefined} onClose={onClose} labelledBy="product-detail-title" wide>
      <ErrorBox message={error} />
      {!p ? (!error && <Spinner />) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <StockPill status={p.stockStatus} />
            {p.status === 'inactive' && <span className="px-2 py-0.5 rounded-full border border-[var(--border)] text-[10px] font-bold text-[var(--text-muted)]">Deactivated</span>}
            <span className="flex-1" />
            <button type="button" className={plainButton} onClick={() => setEditing(true)} disabled={!meta}><Pencil className="w-3.5 h-3.5" /> Edit</button>
            {p.status === 'active' && <button type="button" className={plainButton} onClick={() => setAdjusting(true)}><SlidersHorizontal className="w-3.5 h-3.5" /> Adjust</button>}
            <button type="button" className={plainButton} onClick={() => setConfirmStatus(true)}>{p.status === 'active' ? 'Deactivate' : 'Activate'}</button>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            {[
              ['In stock', `${qty(p.quantity)} ${p.amountUnit ?? ''}`],
              ['Last purchase price', p.purchasePrice > 0 ? birr(p.purchasePrice) : 'Not bought yet'],
              ['Stock value', birr(p.value)],
              ['Last change', dateLabel(p.updatedAt, true)]
            ].map(([k, v]) => (
              <div key={k} className="p-2.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)]">
                <dt className="text-[10px] uppercase tracking-wider font-semibold text-[var(--text-muted)]">{k}</dt>
                <dd className="font-semibold text-[var(--text)] mt-0.5">{v}</dd>
              </div>
            ))}
          </dl>
          {p.description && <p className="text-xs text-[var(--text-muted)] whitespace-pre-line">{p.description}</p>}

          {adjusting && <AdjustForm product={p} onCancel={() => setAdjusting(false)} onSaved={(m) => { setAdjusting(false); setReloadKey((k) => k + 1); onChanged(m); }} />}

          {/* Top Navigation Bar */}
          <nav className="flex border-b border-[var(--border)] -mx-6 px-6" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              aria-controls="history-panel"
              className={tabButtonClass('history')}
              onClick={() => setActiveTab('history')}
            >
              Stock history
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'purchases'}
              aria-controls="purchases-panel"
              className={tabButtonClass('purchases')}
              onClick={() => setActiveTab('purchases')}
            >
              Purchases
            </button>
          </nav>

          {/* Stock History Tab */}
          {activeTab === 'history' && (
            <div id="history-panel" role="tabpanel" aria-labelledby="history-tab">
              <div className="overflow-x-auto rounded-xl border border-[var(--border)] max-h-72">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider sticky top-0">
                    <tr><th className="text-left py-2 px-3">When</th><th className="text-left py-2 px-3">Type</th><th className="text-right py-2 px-3">Before</th><th className="text-right py-2 px-3">Change</th><th className="text-right py-2 px-3">After</th><th className="text-left py-2 px-3">By</th><th className="text-left py-2 px-3">Description</th></tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border)]">
                    {p.movements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-2 px-3 whitespace-nowrap">{dateLabel(m.createdAt, true)}</td>
                        <td className="py-2 px-3"><MovementPill type={m.type} /></td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{qty(m.quantityBefore)}</td>
                        <td className="py-2 px-3 text-right"><QtyChange value={m.quantityChange} /></td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums">{qty(m.quantityAfter)}</td>
                        <td className="py-2 px-3">{m.user}{m.employee && m.employee !== m.user ? <div className="text-[var(--text-muted)]">for {m.employee}</div> : null}</td>
                        <td className="py-2 px-3 text-[var(--text-muted)]">{m.description}</td>
                      </tr>
                    ))}
                    {p.movements.length === 0 && <tr><td colSpan={7} className="py-4 text-center text-[var(--text-muted)]">No movements yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Purchases Tab */}
          {activeTab === 'purchases' && (
            <div id="purchases-panel" role="tabpanel" aria-labelledby="purchases-tab">
              {p.purchases.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm text-[var(--text-muted)]">No purchases recorded yet.</p>
                  <p className="text-xs text-[var(--text-muted)] mt-1">Go to Stock Purchases → New Purchase to buy this product.</p>
                </div>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                  <table className="w-full text-xs">
                    <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                      <tr><th className="text-left py-2 px-3">Date</th><th className="text-right py-2 px-3">Qty</th><th className="text-right py-2 px-3">Price each</th><th className="text-right py-2 px-3">Total</th></tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {p.purchases.map((i, n) => (
                        <tr key={n}>
                          <td className="py-2 px-3 whitespace-nowrap">{dateLabel(i.date)}</td>
                          <td className="py-2 px-3 text-right font-mono">{qty(i.quantity)}</td>
                          <td className="py-2 px-3 text-right font-mono">{birr(i.unitCost)}</td>
                          <td className="py-2 px-3 text-right font-mono">{birr(i.total)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-[var(--card-subtle)] border-t-2 border-[var(--border)]">
                      <tr>
                        <td className="py-2.5 px-3 font-bold text-[var(--text)]">Total</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold">{qty(p.purchases.reduce((sum, i) => sum + i.quantity, 0))}</td>
                        <td className="py-2.5 px-3 text-right font-mono text-[var(--text-muted)]">—</td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-[var(--text)]">{birr(p.purchases.reduce((sum, i) => sum + i.total, 0))}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </div>
          )}

          {editing && meta && <EditProductForm product={p} meta={meta} onClose={() => setEditing(false)} onSaved={(saved) => { setEditing(false); setReloadKey((k) => k + 1); onChanged(`${saved.name} saved.`); }} />}
          {confirmStatus && (
            <ConfirmDialog
              title={p.status === 'active' ? `Deactivate ${p.name}?` : `Activate ${p.name}?`}
              message={p.status === 'active' ? 'It disappears from the purchase and distribution forms. Its stock history and reports are kept, and you can activate it again later.' : 'It can be bought and used again.'}
              confirmLabel={p.status === 'active' ? 'Deactivate' : 'Activate'}
              busy={busy}
              danger={p.status === 'active'}
              onConfirm={toggleStatus}
              onCancel={() => setConfirmStatus(false)}
            />
          )}
        </>
      )}
    </Dialog>
  );
}

/** Adjust: damaged / wasted / lost, or a physical count. The date is today; the person recording is saved. */
function AdjustForm({ product, onCancel, onSaved }: { product: Product; onCancel: () => void; onSaved: (message: string) => void }) {
  const [type, setType] = useState<(typeof ADJUSTMENTS)[number]['value']>('damaged');
  const [counted, setCounted] = useState(String(product.quantity));
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const isCount = type === 'count';
  const change = isCount ? Number(counted) - product.quantity : -Number(amount || 0);
  const label = ADJUSTMENTS.find((a) => a.value === type)?.label ?? type;

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (isCount && (counted === '' || Number(counted) < 0)) return setError('Enter the counted quantity.');
    if (!isCount && !(Number(amount) > 0)) return setError('Enter the quantity.');
    if (!reason.trim()) return setError('Give a reason.');
    if (change === 0) return setError('Nothing changes: the count matches the stock on record.');
    if (product.quantity + change < 0) return setError(`Only ${qty(product.quantity)} ${product.amountUnit} in stock.`);
    setConfirming(true);
  };

  const save = async () => {
    setSaving(true);
    try {
      const base = { type, reason: reason.trim() };
      const m = await stockApi.adjust(product.id, isCount ? { ...base, countedQuantity: Number(counted) } : { ...base, quantity: Number(amount) });
      onSaved(`${product.name}: ${label} ${m.quantityChange > 0 ? '+' : ''}${qty(m.quantityChange)} → ${qty(m.quantityAfter)} in stock.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
      setConfirming(false);
      setSaving(false);
    }
  };

  return (
    <form onSubmit={check} className="p-3 rounded-xl border border-[var(--gold)]/40 bg-[var(--gold)]/5 space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <div>
          <label className={labelClass} htmlFor="adj-type">Type</label>
          <select id="adj-type" className={inputClass} value={type} onChange={(e) => setType(e.target.value as typeof type)}>
            {ADJUSTMENTS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
          </select>
          <p className="text-[10px] text-[var(--text-muted)] mt-0.5">{ADJUSTMENTS.find((a) => a.value === type)?.hint}</p>
        </div>
        {isCount ? (
          <div>
            <label className={labelClass} htmlFor="adj-count">Counted quantity ({product.amountUnit})</label>
            <input id="adj-count" type="number" min={0} step="any" className={`${inputClass} font-mono`} value={counted} onChange={(e) => setCounted(e.target.value)} />
          </div>
        ) : (
          <div>
            <label className={labelClass} htmlFor="adj-qty">Quantity ({product.amountUnit})</label>
            <input id="adj-qty" type="number" min={0} step="any" className={`${inputClass} font-mono`} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
        )}
        <div className="sm:col-span-2">
          <label className={labelClass} htmlFor="adj-reason">Reason</label>
          <input id="adj-reason" className={inputClass} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Bottle broke while cleaning" />
        </div>
      </div>
      <p className="text-[11px] text-[var(--text-muted)]">On record: {qty(product.quantity)} → after: {qty(Math.max(0, product.quantity + (Number.isFinite(change) ? change : 0)))} {product.amountUnit}. Saved in the stock history; nothing is overwritten.</p>
      <ErrorBox message={error} />
      <div className="flex justify-end gap-2">
        <button type="button" className={plainButton} onClick={onCancel}>Cancel</button>
        <button type="submit" className={goldButton}>Review</button>
      </div>
      {confirming && (
        <ConfirmDialog
          title={`Record: ${label}?`}
          message={<>{product.name}: <strong>{change > 0 ? '+' : ''}{qty(change)}</strong> ({qty(product.quantity)} → {qty(product.quantity + change)}). Reason: {reason.trim()}</>}
          confirmLabel="Record"
          busy={saving}
          onConfirm={save}
          onCancel={() => setConfirming(false)}
        />
      )}
    </form>
  );
}

/**
 * Quick Purchase Form: Buy a specific product directly from the product card.
 * Pre-filled with the selected product, only needs quantity and price.
 */
function QuickPurchaseForm({ product, onClose, onSaved }: { product: Product; onClose: () => void; onSaved: (p: Purchase) => void }) {
  const [requestId] = useState(newRequestId);
  const [quantity, setQuantity] = useState('');
  const [price, setPrice] = useState(product.purchasePrice > 0 ? String(product.purchasePrice) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const total = Math.round((Number(quantity) || 0) * (Number(price) || 0) * 100) / 100;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!(Number(quantity) > 0)) return setError('Enter the quantity bought.');
    if (price === '' || Number(price) < 0) return setError('Enter the price for each (0 or more).');
    setSaving(true);
    try {
      onSaved(await stockApi.createPurchase({ requestId, items: [{ productId: product.id, quantity: Number(quantity), unitCost: Number(price) }] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the purchase.');
      setSaving(false);
    }
  };

  return (
    <Dialog title={`Purchase: ${product.name}`} subtitle="Stock goes up, and the cost is recorded in Finance. Today's date is used." onClose={onClose} labelledBy="quick-purchase-title">
      <form onSubmit={save} className="space-y-3">
        <div className="p-3 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs">
          <div className="flex justify-between items-center">
            <span className="text-[var(--text-muted)]">Current stock</span>
            <span className="font-mono font-semibold">{qty(product.quantity)} {product.amountUnit}</span>
          </div>
          {product.purchasePrice > 0 && (
            <div className="flex justify-between items-center mt-1">
              <span className="text-[var(--text-muted)]">Last purchase price</span>
              <span className="font-mono">{birr(product.purchasePrice)}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className={labelClass} htmlFor="qpf-qty">Quantity ({product.amountUnit})</label>
            <input 
              id="qpf-qty" 
              type="number" 
              min={0} 
              step="any" 
              inputMode="decimal" 
              className={`${inputClass} font-mono`} 
              value={quantity} 
              onChange={(e) => setQuantity(e.target.value)} 
              autoFocus 
            />
          </div>
          <div>
            <label className={labelClass} htmlFor="qpf-price">Purchase price each (Birr)</label>
            <input 
              id="qpf-price" 
              type="number" 
              min={0} 
              step="0.01" 
              inputMode="decimal" 
              className={`${inputClass} font-mono`} 
              value={price} 
              onChange={(e) => setPrice(e.target.value)} 
            />
          </div>
        </div>

        {product.purchasePrice > 0 && Number(price) !== product.purchasePrice && (
          <p className="text-[11px] text-[var(--text-muted)]">
            Price changed from {birr(product.purchasePrice)} to {birr(Number(price) || 0)}. Earlier purchases keep their own price.
          </p>
        )}

        {Number(quantity) > 0 && (
          <div className="p-3 rounded-xl bg-[var(--gold)]/5 border border-[var(--gold)]/30 text-xs">
            <div className="flex justify-between items-center">
              <span className="text-[var(--text-muted)]">Total cost</span>
              <span className="font-mono font-bold text-[var(--text)]">{birr(total)}</span>
            </div>
            <div className="flex justify-between items-center mt-1">
              <span className="text-[var(--text-muted)]">New stock level</span>
              <span className="font-mono font-semibold text-[var(--text)]">
                {qty(product.quantity)} → {qty(product.quantity + Number(quantity))} {product.amountUnit}
              </span>
            </div>
          </div>
        )}

        <ErrorBox message={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className={plainButton} onClick={onClose} disabled={saving}>Cancel</button>
          <button type="submit" className={goldButton} disabled={saving}>
            <ShoppingCart className="w-4 h-4" /> {saving ? 'Saving…' : 'Purchase'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
