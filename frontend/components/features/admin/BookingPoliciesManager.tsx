'use client';

import React, { useState, useEffect } from 'react';
import { Calendar, Clock, Save, AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { useAdminSettings } from '@/hooks/use-admin-settings';
import { useServerDate } from '@/hooks/use-server-date';

export default function BookingPoliciesManager() {
  const { settings, loading, error, refetch } = useAdminSettings();
  const { today: serverToday, time: serverTime } = useServerDate();
  
  const [minimumDaysAhead, setMinimumDaysAhead] = useState(0);
  const [morningEndTime, setMorningEndTime] = useState('12:00');
  const [afternoonEndTime, setAfternoonEndTime] = useState('17:00');
  const [eveningEndTime, setEveningEndTime] = useState('23:59');
  
  const [isSaving, setIsSaving] = useState(false);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const [saveMessage, setSaveMessage] = useState('');
  const [hasChanges, setHasChanges] = useState(false);

  // Load settings when they arrive
  useEffect(() => {
    if (settings) {
      setMinimumDaysAhead(settings.minimumDaysAhead);
      setMorningEndTime(settings.periodEndTimes.morning);
      setAfternoonEndTime(settings.periodEndTimes.afternoon);
      setEveningEndTime(settings.periodEndTimes.evening);
    }
  }, [settings]);

  // Track if there are unsaved changes
  useEffect(() => {
    if (!settings) return;
    
    const changed = 
      minimumDaysAhead !== settings.minimumDaysAhead ||
      morningEndTime !== settings.periodEndTimes.morning ||
      afternoonEndTime !== settings.periodEndTimes.afternoon ||
      eveningEndTime !== settings.periodEndTimes.evening;
    
    setHasChanges(changed);
  }, [settings, minimumDaysAhead, morningEndTime, afternoonEndTime, eveningEndTime]);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveStatus('idle');
    setSaveMessage('');

    try {
      const response = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          minimumDaysAhead,
          periodEndTimes: {
            morning: morningEndTime,
            afternoon: afternoonEndTime,
            evening: eveningEndTime,
          },
        }),
      });

      const result = await response.json();

      if (response.ok && result.success) {
        setSaveStatus('success');
        setSaveMessage('Booking policies updated successfully!');
        await refetch(); // Refresh settings
        setTimeout(() => {
          setSaveStatus('idle');
          setSaveMessage('');
        }, 3000);
      } else {
        throw new Error(result.error?.message || 'Failed to save settings');
      }
    } catch (err) {
      console.error('Error saving booking policies:', err);
      setSaveStatus('error');
      setSaveMessage(err instanceof Error ? err.message : 'Failed to save settings. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    if (settings) {
      setMinimumDaysAhead(settings.minimumDaysAhead);
      setMorningEndTime(settings.periodEndTimes.morning);
      setAfternoonEndTime(settings.periodEndTimes.afternoon);
      setEveningEndTime(settings.periodEndTimes.evening);
    }
  };

  // Calculate earliest bookable date for preview
  const getEarliestBookableDate = () => {
    if (!serverToday) return '...';
    const date = new Date(serverToday + 'T00:00:00+03:00');
    date.setDate(date.getDate() + minimumDaysAhead);
    return date.toISOString().slice(0, 10);
  };

  if (loading && !settings) {
    return (
      <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm">
        <div className="flex items-center justify-center py-8">
          <div className="text-sm text-[var(--text-muted)]">Loading booking policies...</div>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-2xl bg-red-500/10 border border-red-500/30">
        <div className="flex items-start gap-2">
          <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
          <div>
            <div className="font-semibold text-sm text-red-600 dark:text-red-400">Failed to load settings</div>
            <div className="text-xs text-red-600/80 dark:text-red-400/80 mt-1">{error}</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 rounded-2xl bg-[var(--card)] border border-[var(--border)] shadow-sm space-y-6">
      {/* Header */}
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 className="font-serif text-lg font-bold text-[var(--text)] flex items-center gap-2">
            <Calendar className="w-5 h-5 text-[var(--gold)]" />
            <span>Booking Policies & Date Restrictions</span>
          </h3>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Configure advance notice requirements and period end times for booking validation
          </p>
        </div>

        {/* Server Date Badge */}
        {serverToday && (
          <div className="text-right">
            <div className="text-[10px] text-[var(--text-muted)] uppercase tracking-wide">Server Date</div>
            <div className="font-mono text-sm font-bold text-[var(--gold-text)]">{serverToday}</div>
            <div className="font-mono text-[10px] text-[var(--text-muted)]">{serverTime} EAT</div>
          </div>
        )}
      </div>

      {/* Minimum Days Ahead */}
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <div>
            <label className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--gold)]" />
              <span>Minimum Advance Notice (Days)</span>
            </label>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              How many days in advance clients must book. 0 = same-day bookings allowed.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <input
              type="number"
              min="0"
              max="30"
              value={minimumDaysAhead}
              onChange={(e) => setMinimumDaysAhead(Math.max(0, parseInt(e.target.value) || 0))}
              className="w-full px-4 py-2.5 rounded-xl bg-[var(--input-bg)] border border-[var(--border)] text-sm font-mono text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)] transition-all"
            />
            <div className="flex flex-wrap gap-1.5">
              {[0, 1, 2, 3, 7].map((days) => (
                <button
                  key={days}
                  type="button"
                  onClick={() => setMinimumDaysAhead(days)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                    minimumDaysAhead === days
                      ? 'bg-[var(--gold)] text-black'
                      : 'bg-[var(--card-subtle)] text-[var(--text)] hover:bg-[var(--surface)] border border-[var(--border)]'
                  }`}
                >
                  {days === 0 ? 'Today OK' : `${days} day${days > 1 ? 's' : ''}`}
                </button>
              ))}
            </div>
          </div>

          {/* Preview */}
          <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
            <div className="text-xs font-semibold text-[var(--text)] flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 text-[var(--gold)]" />
              <span>Booking Preview</span>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Today:</span>
                <span className="font-mono font-semibold text-[var(--text)]">{serverToday || '...'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-muted)]">Earliest bookable:</span>
                <span className="font-mono font-semibold text-[var(--gold-text)]">{getEarliestBookableDate()}</span>
              </div>
              <div className="pt-2 mt-2 border-t border-[var(--border)]">
                <span className="text-[var(--text-muted)]">
                  {minimumDaysAhead === 0 
                    ? 'Same-day bookings are allowed' 
                    : `Clients must book ${minimumDaysAhead} day${minimumDaysAhead > 1 ? 's' : ''} ahead`
                  }
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Period End Times */}
      <div className="space-y-3 pt-4 border-t border-[var(--border)]">
        <div>
          <label className="text-sm font-semibold text-[var(--text)] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[var(--gold)]" />
            <span>Period End Times</span>
          </label>
          <p className="text-xs text-[var(--text-muted)] mt-1">
            Define when each booking period ends. Used for period-specific availability checks.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {/* Morning */}
          <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
            <div className="text-xs font-semibold text-[var(--text)]">Morning Period</div>
            <div className="text-[10px] text-[var(--text-muted)]">Ends at:</div>
            <input
              type="time"
              value={morningEndTime}
              onChange={(e) => setMorningEndTime(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm font-mono text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">Default: 12:00 (Noon)</div>
          </div>

          {/* Afternoon */}
          <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
            <div className="text-xs font-semibold text-[var(--text)]">Afternoon Period</div>
            <div className="text-[10px] text-[var(--text-muted)]">Ends at:</div>
            <input
              type="time"
              value={afternoonEndTime}
              onChange={(e) => setAfternoonEndTime(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm font-mono text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">Default: 17:00 (5 PM)</div>
          </div>

          {/* Evening */}
          <div className="p-4 rounded-xl bg-[var(--card-subtle)] border border-[var(--border)] space-y-2">
            <div className="text-xs font-semibold text-[var(--text)]">Evening Period</div>
            <div className="text-[10px] text-[var(--text-muted)]">Ends at:</div>
            <input
              type="time"
              value={eveningEndTime}
              onChange={(e) => setEveningEndTime(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-sm font-mono text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--gold)]"
            />
            <div className="text-[10px] text-[var(--text-muted)]">Default: 23:59 (End of day)</div>
          </div>
        </div>
      </div>

      {/* Save Status Message */}
      {saveStatus !== 'idle' && saveMessage && (
        <div className={`p-3 rounded-xl border flex items-start gap-2 ${
          saveStatus === 'success'
            ? 'bg-emerald-500/10 border-emerald-500/30'
            : 'bg-red-500/10 border-red-500/30'
        }`}>
          {saveStatus === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
          )}
          <span className={`text-xs font-medium ${
            saveStatus === 'success'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-600 dark:text-red-400'
          }`}>
            {saveMessage}
          </span>
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <button
          type="button"
          onClick={handleSave}
          disabled={!hasChanges || isSaving}
          className={`px-5 py-2.5 rounded-xl text-sm font-bold transition-all shadow-sm flex items-center gap-2 ${
            !hasChanges || isSaving
              ? 'bg-zinc-300 dark:bg-zinc-700 text-zinc-500 cursor-not-allowed'
              : 'bg-gradient-to-r from-[#D4AF37] to-[#AA771C] text-black hover:opacity-90'
          }`}
        >
          <Save className="w-4 h-4" />
          <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
        </button>

        {hasChanges && (
          <button
            type="button"
            onClick={handleReset}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold bg-[var(--card-subtle)] text-[var(--text)] hover:bg-[var(--surface)] border border-[var(--border)] transition-colors"
          >
            Cancel
          </button>
        )}

        {!hasChanges && saveStatus === 'idle' && (
          <span className="text-xs text-[var(--text-muted)]">
            All changes are saved
          </span>
        )}
      </div>
    </div>
  );
}
