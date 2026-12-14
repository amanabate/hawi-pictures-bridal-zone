import React, { useEffect, useState } from 'react';
import { Download, FileText, Printer, FileDown } from 'lucide-react';
import { addisToday, Product, Report, REPORTS, ReportType, StockMeta, stockApi } from '@/lib/stock';
import { birr } from '@/lib/employees';
import { cardClass, ErrorBox, goldButton, inputClass, labelClass, plainButton, Spinner } from '../employees/ui';
import { EmptyState } from '../portal/parts';
import { ProductPicker } from './parts';
import { exportTableToPDF } from '@/lib/pdf-export';

const STOCK_STATUS_TEXT: Record<string, string> = { in_stock: 'In stock', low_stock: 'Low stock', out_of_stock: 'Out of stock', active: 'Active', inactive: 'Deactivated' };

/** Stock reports from the database, with filters, CSV export and print / save as PDF. */
export default function ReportsTab({ meta }: { meta: StockMeta | null }) {
  const [type, setType] = useState<ReportType>('inventory');
  const [product, setProduct] = useState<Product | null>(null);
  const [categoryId, setCategoryId] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [from, setFrom] = useState(() => addisToday().slice(0, 8) + '01');
  const [to, setTo] = useState(addisToday());
  const [report, setReport] = useState<Report | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const def = REPORTS.find((r) => r.type === type)!;
  const has = (f: (typeof def.filters)[number]) => def.filters.includes(f);
  const params = {
    type,
    productId: has('product') ? product?.id : undefined,
    categoryId: has('category') ? categoryId : undefined,
    employeeId: has('employee') ? employeeId : undefined,
    from: has('dates') ? from : undefined,
    to: has('dates') ? to : undefined
  };
  const key = JSON.stringify(params);

  useEffect(() => {
    let alive = true;
    stockApi.report(JSON.parse(key))
      .then((r) => { if (alive) { setReport(r); setError(''); } })
      .catch((err) => alive && setError(err instanceof Error ? err.message : 'Could not load the report.'))
      .finally(() => alive && setLoading(false));
    return () => { alive = false; };
  }, [key]);

  const pick = (t: ReportType) => {
    if (t === type) return;
    setLoading(true);
    setReport(null);
    setType(t);
  };

  const exportCsv = () => stockApi.downloadReportCsv(params, `hawi_stock_${type}_${addisToday()}.csv`).catch((err) => setError(err instanceof Error ? err.message : 'Export failed.'));

  const exportPdf = () => {
    if (!report) return;
    
    const subtitle = has('dates') ? `${from} to ${to}` : undefined;
    
    exportTableToPDF({
      title: report.title,
      subtitle,
      columns: report.columns.map(col => ({
        header: col.label,
        key: col.key,
        width: 'auto'
      })),
      data: report.rows.map(row => {
        const formatted: Record<string, any> = {};
        report.columns.forEach(col => {
          formatted[col.key] = cell(row[col.key], col.kind, col.key);
        });
        return formatted;
      }),
      filename: `hawi_stock_${type}_${addisToday()}.pdf`,
      orientation: report.columns.length > 5 ? 'landscape' : 'portrait',
      footerText: `Stock Report · ${report.title}`
    });
  };

  const cell = (v: string | number | null | undefined, kind: Report['columns'][number]['kind'], k: string) => {
    if (v === null || v === undefined || v === '') return '—';
    if (kind === 'money') return birr(Number(v));
    if (kind === 'number') return Number(v).toLocaleString('en-US', { maximumFractionDigits: 3 });
    if (k === 'stockStatus' || k === 'status') return STOCK_STATUS_TEXT[String(v)] ?? String(v);
    return String(v);
  };

  return (
    <div className="space-y-4 stock-report">
      <div className="flex flex-wrap gap-1.5 print:hidden" role="tablist" aria-label="Reports">
        {REPORTS.map((r) => (
          <button key={r.type} type="button" role="tab" aria-selected={type === r.type} onClick={() => pick(r.type)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${type === r.type ? 'bg-[var(--gold)] text-black border-[var(--gold)]' : 'border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'}`}>
            {r.label}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-2 print:hidden">
        {has('product') && (
          <div className="min-w-56">
            <span className={labelClass}>Product</span>
            <ProductPicker value={product} onChange={setProduct} placeholder="All products" />
          </div>
        )}
        {has('category') && (
          <div>
            <label className={labelClass} htmlFor="rp-cat">Category</label>
            <select id="rp-cat" className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All categories</option>
              {meta?.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        )}
        {has('employee') && (
          <div>
            <label className={labelClass} htmlFor="rp-emp">Employee</label>
            <select id="rp-emp" className={inputClass} value={employeeId} onChange={(e) => setEmployeeId(e.target.value)}>
              <option value="">All employees</option>
              {meta?.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </div>
        )}
        {has('dates') && (
          <>
            <div>
              <label className={labelClass} htmlFor="rp-from">From</label>
              <input id="rp-from" type="date" className={inputClass} value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <label className={labelClass} htmlFor="rp-to">To</label>
              <input id="rp-to" type="date" className={inputClass} value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </>
        )}
        <span className="flex-1" />
        <button type="button" className={plainButton} onClick={() => window.print()} disabled={!report}><Printer className="w-4 h-4" /> Print</button>
        <button type="button" className={plainButton} onClick={exportPdf} disabled={!report}><FileDown className="w-4 h-4" /> Save as PDF</button>
        <button type="button" className={goldButton} onClick={exportCsv} disabled={!report}><Download className="w-4 h-4" /> Export CSV</button>
      </div>

      <ErrorBox message={error} />
      <section className={`${cardClass} overflow-hidden`}>
        <div className="px-4 py-3 border-b border-[var(--border)] flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-serif font-bold text-lg">{report?.title ?? def.label}</h2>
          {report && (
            <p className="text-xs text-[var(--text-muted)]">
              {Object.entries(report.totals).map(([k, v]) => `${k === 'withinDays' ? 'within days' : k.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${['value', 'total'].includes(k) ? birr(v) : v.toLocaleString('en-US')}`).join(' · ')}
              {has('dates') ? ` · ${from} to ${to}` : ''}
            </p>
          )}
        </div>
        {loading ? <Spinner /> : !report || report.rows.length === 0 ? (
          <EmptyState icon={FileText} title="Nothing to report" hint="No records match these filters." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr>{report.columns.map((c) => <th key={c.key} className={`py-2.5 px-3 ${c.kind === 'text' ? 'text-left' : 'text-right'}`}>{c.label}</th>)}</tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {report.rows.map((row, i) => (
                  <tr key={i}>
                    {report.columns.map((c) => (
                      <td key={c.key} className={`py-2 px-3 ${c.kind === 'text' ? '' : 'text-right font-mono tabular-nums'} ${c.key === 'name' || c.key === 'product' || c.key === 'employee' || c.key === 'customer' || c.key === 'category' ? 'font-semibold' : ''}`}>
                        {cell(row[c.key], c.kind, c.key)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
