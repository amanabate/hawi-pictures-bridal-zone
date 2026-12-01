import React, { useEffect, useState } from 'react';
import { CustomerUsage, qty, stockApi } from '@/lib/stock';
import { birr, dateLabel } from '@/lib/employees';
import { Dialog, ErrorBox, Spinner } from '../employees/ui';

/** A bride/customer's stock usage history: every product recorded for them, who used it, and totals. */
export default function CustomerUsageDialog({ customerId, onClose }: { customerId: number; onClose: () => void }) {
  const [data, setData] = useState<CustomerUsage | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    stockApi.customerUsage(customerId).then(setData).catch((err) => setError(err instanceof Error ? err.message : 'Could not load the history.'));
  }, [customerId]);

  return (
    <Dialog title={data ? `Products used for ${data.customer.name}` : 'Customer usage'} subtitle={data ? `${data.customer.phone} · ${data.totals.lines} line${data.totals.lines === 1 ? '' : 's'} · ${birr(data.totals.value)} at cost${data.pending ? ` · ${data.pending} waiting approval` : ''}` : undefined} onClose={onClose} labelledBy="customer-usage-title" wide>
      <ErrorBox message={error} />
      {!data ? (!error && <Spinner />) : data.usages.length === 0 ? (
        <p className="text-sm text-[var(--text-muted)]">No approved stock usage is recorded for this customer yet.</p>
      ) : (
        <>
          <h4 className="font-serif font-bold">Totals by product</h4>
          <div className="flex flex-wrap gap-2">
            {data.totals.byProduct.map((p) => (
              <span key={`${p.product}-${p.unit}`} className="px-3 py-1.5 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] text-xs">
                <strong>{qty(p.quantity)} {p.unit}</strong> {p.product} <span className="text-[var(--text-muted)]">· {birr(p.value)}</span>
              </span>
            ))}
          </div>
          <h4 className="font-serif font-bold">Every usage</h4>
          <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
            <table className="w-full text-xs">
              <thead className="bg-[var(--card-subtle)] text-[var(--text-muted)] uppercase text-[10px] tracking-wider">
                <tr><th className="text-left py-2 px-3">Date</th><th className="text-left py-2 px-3">Product</th><th className="text-right py-2 px-3">Qty</th><th className="text-left py-2 px-3">Reason</th><th className="text-left py-2 px-3">Employee</th><th className="text-left py-2 px-3">Booking</th><th className="text-left py-2 px-3">Recorded by</th></tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {data.usages.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2 px-3 whitespace-nowrap">{dateLabel(u.usageDate)}</td>
                    <td className="py-2 px-3 font-semibold">{u.product.name}</td>
                    <td className="py-2 px-3 text-right font-mono">{qty(u.quantity)} {u.product.amountUnit}</td>
                    <td className="py-2 px-3">{u.reasonLabel}</td>
                    <td className="py-2 px-3">{u.employee?.name ?? '—'}</td>
                    <td className="py-2 px-3 font-mono">{u.booking?.code ?? '—'}</td>
                    <td className="py-2 px-3">{u.reportedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Dialog>
  );
}
