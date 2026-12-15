import React, { memo } from 'react';
import { Clock, CheckCircle2, Coins, AlertTriangle } from 'lucide-react';

interface DashboardStatsProps {
  pendingCount: number;
  confirmedCount: number;
  completedCount: number;
  revenueToday: number;
  formatCurrency: (amount: number) => string;
}

/**
 * Memoized dashboard statistics cards
 */
const DashboardStats = memo<DashboardStatsProps>(({
  pendingCount,
  confirmedCount,
  completedCount,
  revenueToday,
  formatCurrency,
}) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
      <StatCard
        icon={Clock}
        title="Pending"
        value={pendingCount}
        color="yellow"
      />
      <StatCard
        icon={CheckCircle2}
        title="Confirmed"
        value={confirmedCount}
        color="blue"
      />
      <StatCard
        icon={CheckCircle2}
        title="Completed"
        value={completedCount}
        color="green"
      />
      <StatCard
        icon={Coins}
        title="Revenue Today"
        value={formatCurrency(revenueToday)}
        color="gold"
        isMonetary
      />
    </div>
  );
});

DashboardStats.displayName = 'DashboardStats';

interface StatCardProps {
  icon: React.ElementType;
  title: string;
  value: number | string;
  color: 'yellow' | 'blue' | 'green' | 'gold';
  isMonetary?: boolean;
}

/**
 * Individual stat card - memoized
 */
const StatCard = memo<StatCardProps>(({ icon: Icon, title, value, color, isMonetary }) => {
  const colorClasses = {
    yellow: 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600',
    blue: 'bg-blue-50 dark:bg-blue-900/20 text-blue-600',
    green: 'bg-green-50 dark:bg-green-900/20 text-green-600',
    gold: 'bg-[var(--gold)]/10 text-[var(--gold)]',
  };

  return (
    <div className="bg-[var(--bg-elevated)] rounded-xl p-6 border border-[var(--border)]">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm text-[var(--text-muted)] mb-1">{title}</p>
          <p className={`text-2xl font-bold ${isMonetary ? 'text-[var(--gold)]' : 'text-[var(--text)]'}`}>
            {value}
          </p>
        </div>
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>
          <Icon className="w-6 h-6" />
        </div>
      </div>
    </div>
  );
});

StatCard.displayName = 'StatCard';

export default DashboardStats;
