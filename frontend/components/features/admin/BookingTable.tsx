import React, { memo } from 'react';
import { Eye, Trash2, CheckCircle2, XCircle, Clock, AlertTriangle } from 'lucide-react';
import { Booking } from '@/lib/storage';
import { useLanguage } from '@/lib/language-context';

interface BookingTableProps {
  bookings: Booking[];
  onSelect: (booking: Booking) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
  selectedId?: string;
}

/**
 * Memoized booking table component - only re-renders when bookings array changes
 */
const BookingTable = memo<BookingTableProps>(({ bookings, onSelect, onDelete, selectedId }) => {
  const { formatCurrency, formatDate } = useLanguage();

  if (bookings.length === 0) {
    return (
      <div className="text-center py-12 text-[var(--text-muted)]">
        No bookings found
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full">
        <thead>
          <tr className="border-b border-[var(--border)]">
            <th className="text-left p-3 text-sm font-medium text-[var(--text-muted)]">Code</th>
            <th className="text-left p-3 text-sm font-medium text-[var(--text-muted)]">Customer</th>
            <th className="text-left p-3 text-sm font-medium text-[var(--text-muted)]">Event Date</th>
            <th className="text-left p-3 text-sm font-medium text-[var(--text-muted)]">Package</th>
            <th className="text-left p-3 text-sm font-medium text-[var(--text-muted)]">Status</th>
            <th className="text-left p-3 text-sm font-medium text-[var(--text-muted)]">Amount</th>
            <th className="text-right p-3 text-sm font-medium text-[var(--text-muted)]">Actions</th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((booking) => (
            <BookingRow
              key={booking.id}
              booking={booking}
              isSelected={booking.id === selectedId}
              onSelect={onSelect}
              onDelete={onDelete}
              formatCurrency={formatCurrency}
              formatDate={formatDate}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
});

BookingTable.displayName = 'BookingTable';

interface BookingRowProps {
  booking: Booking;
  isSelected: boolean;
  onSelect: (booking: Booking) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
  formatCurrency: (amount: number) => string;
  formatDate: (date: string) => string;
}

/**
 * Individual booking row - memoized to prevent re-renders
 */
const BookingRow = memo<BookingRowProps>(({ 
  booking, 
  isSelected, 
  onSelect, 
  onDelete, 
  formatCurrency, 
  formatDate 
}) => {
  const statusIcons = {
    Pending: Clock,
    Confirmed: CheckCircle2,
    Completed: CheckCircle2,
    Rejected: XCircle,
    Cancelled: XCircle,
    Expired: AlertTriangle,
  };

  const statusColors = {
    Pending: 'text-yellow-600 bg-yellow-50 dark:bg-yellow-900/20',
    Confirmed: 'text-blue-600 bg-blue-50 dark:bg-blue-900/20',
    Completed: 'text-green-600 bg-green-50 dark:bg-green-900/20',
    Rejected: 'text-red-600 bg-red-50 dark:bg-red-900/20',
    Cancelled: 'text-gray-600 bg-gray-50 dark:bg-gray-900/20',
    Expired: 'text-orange-600 bg-orange-50 dark:bg-orange-900/20',
  };

  const StatusIcon = statusIcons[booking.status] || Clock;
  const statusColorClass = statusColors[booking.status] || '';

  return (
    <tr
      className={`border-b border-[var(--border)] hover:bg-[var(--bg-elevated)] transition-colors cursor-pointer ${
        isSelected ? 'bg-[var(--bg-elevated)]' : ''
      }`}
      onClick={() => onSelect(booking)}
    >
      <td className="p-3 text-sm font-medium">{booking.bookingCode}</td>
      <td className="p-3 text-sm">{booking.fullName}</td>
      <td className="p-3 text-sm">{formatDate(booking.eventDate)}</td>
      <td className="p-3 text-sm">{booking.packageName}</td>
      <td className="p-3">
        <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-full text-xs font-medium ${statusColorClass}`}>
          <StatusIcon className="w-3 h-3" />
          {booking.status}
        </span>
      </td>
      <td className="p-3 text-sm">{formatCurrency(booking.packagePrice)}</td>
      <td className="p-3 text-right">
        <div className="flex items-center justify-end gap-2">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onSelect(booking);
            }}
            className="p-2 hover:bg-[var(--bg)] rounded-lg transition-colors"
            title="View details"
          >
            <Eye className="w-4 h-4" />
          </button>
          {booking.status !== 'Completed' && (
            <button
              onClick={(e) => onDelete(booking.id, e)}
              className="p-2 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors text-red-600"
              title="Delete"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}, (prevProps, nextProps) => {
  // Custom comparison for performance
  return (
    prevProps.booking.id === nextProps.booking.id &&
    prevProps.booking.status === nextProps.booking.status &&
    prevProps.isSelected === nextProps.isSelected
  );
});

BookingRow.displayName = 'BookingRow';

export default BookingTable;
