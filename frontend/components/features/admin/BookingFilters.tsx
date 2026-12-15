import React, { memo, useCallback } from 'react';
import { Search } from 'lucide-react';

interface BookingFiltersProps {
  statusFilter: 'All' | 'Pending' | 'Confirmed' | 'Completed' | 'Rejected' | 'Cancelled' | 'Expired' | 'Not notified';
  searchQuery: string;
  pendingCount: number;
  confirmedCount: number;
  completedCount: number;
  onStatusFilterChange: (status: BookingFiltersProps['statusFilter']) => void;
  onSearchChange: (query: string) => void;
}

/**
 * Memoized booking filters component - only re-renders when props change
 */
const BookingFilters = memo<BookingFiltersProps>(({
  statusFilter,
  searchQuery,
  pendingCount,
  confirmedCount,
  completedCount,
  onStatusFilterChange,
  onSearchChange,
}) => {
  const handleSearchChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    onSearchChange(e.target.value);
  }, [onSearchChange]);

  return (
    <div className="mb-6 space-y-4">
      {/* Search Bar */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-[var(--text-muted)]" />
        <input
          type="text"
          placeholder="Search by name, code, phone, or venue..."
          value={searchQuery}
          onChange={handleSearchChange}
          className="w-full pl-10 pr-4 py-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all"
        />
      </div>

      {/* Status Filter Buttons */}
      <div className="flex flex-wrap gap-2">
        <FilterButton
          active={statusFilter === 'All'}
          onClick={() => onStatusFilterChange('All')}
          label="All"
        />
        <FilterButton
          active={statusFilter === 'Pending'}
          onClick={() => onStatusFilterChange('Pending')}
          label="Pending"
          badge={pendingCount}
          color="yellow"
        />
        <FilterButton
          active={statusFilter === 'Confirmed'}
          onClick={() => onStatusFilterChange('Confirmed')}
          label="Confirmed"
          badge={confirmedCount}
          color="blue"
        />
        <FilterButton
          active={statusFilter === 'Completed'}
          onClick={() => onStatusFilterChange('Completed')}
          label="Completed"
          badge={completedCount}
          color="green"
        />
        <FilterButton
          active={statusFilter === 'Rejected'}
          onClick={() => onStatusFilterChange('Rejected')}
          label="Rejected"
        />
        <FilterButton
          active={statusFilter === 'Cancelled'}
          onClick={() => onStatusFilterChange('Cancelled')}
          label="Cancelled"
        />
        <FilterButton
          active={statusFilter === 'Expired'}
          onClick={() => onStatusFilterChange('Expired')}
          label="Expired"
        />
        <FilterButton
          active={statusFilter === 'Not notified'}
          onClick={() => onStatusFilterChange('Not notified')}
          label="Not Notified"
        />
      </div>
    </div>
  );
});

BookingFilters.displayName = 'BookingFilters';

interface FilterButtonProps {
  active: boolean;
  onClick: () => void;
  label: string;
  badge?: number;
  color?: 'yellow' | 'blue' | 'green';
}

/**
 * Individual filter button - memoized
 */
const FilterButton = memo<FilterButtonProps>(({ active, onClick, label, badge, color }) => {
  const badgeColors = {
    yellow: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-100',
    blue: 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100',
    green: 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100',
  };

  const badgeColorClass = color ? badgeColors[color] : 'bg-[var(--gold)]/20 text-[var(--gold)]';

  return (
    <button
      onClick={onClick}
      className={`px-4 py-2 rounded-lg font-medium transition-all ${
        active
          ? 'bg-[var(--gold)] text-white'
          : 'bg-[var(--bg-elevated)] text-[var(--text)] hover:bg-[var(--gold)]/10'
      }`}
    >
      <span className="flex items-center gap-2">
        {label}
        {badge !== undefined && badge > 0 && (
          <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${badgeColorClass}`}>
            {badge}
          </span>
        )}
      </span>
    </button>
  );
});

FilterButton.displayName = 'FilterButton';

export default BookingFilters;
