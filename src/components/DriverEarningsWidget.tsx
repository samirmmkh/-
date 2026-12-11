import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, CalendarDays, Coins, TrendingUp } from 'lucide-react';
import type { Order } from '@/src/types/app';

export interface EarningsTotals {
  tripsCount: number;
  grossFare: number;
  commission: number;
  netEarnings: number;
}

export interface EarningsBucket extends EarningsTotals {
  key: string;
  label: string;
  sublabel: string;
}

export interface DriverEarningsSummary {
  today: EarningsTotals;
  thisWeek: EarningsTotals;
  allTime: EarningsTotals;
  daily: EarningsBucket[];
  weekly: EarningsBucket[];
}

interface DriverEarningsWidgetProps {
  driverId: string;
  orders: Order[];
  apiBaseUrl?: string;
}

type BreakdownPeriod = 'daily' | 'weekly';

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function toLocalDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatArabicShortDate(date: Date): string {
  return date.toLocaleDateString('ar-EG', { day: 'numeric', month: 'numeric' });
}

function formatArabicWeekday(date: Date): string {
  return date.toLocaleDateString('ar-EG', { weekday: 'short' });
}

function makeEmptyTotals(): EarningsTotals {
  return { tripsCount: 0, grossFare: 0, commission: 0, netEarnings: 0 };
}

function finalizeTotals(totals: EarningsTotals): EarningsTotals {
  return {
    tripsCount: totals.tripsCount,
    grossFare: roundCurrency(totals.grossFare),
    commission: roundCurrency(totals.commission),
    netEarnings: roundCurrency(totals.netEarnings),
  };
}

function computeEarningsFromOrders(driverId: string, orders: Order[]): DriverEarningsSummary {
  const completed = orders.filter((o) => o.driverId === driverId && o.status === 'completed');

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = toLocalDayKey(todayMidnight);
  const msPerDay = 24 * 60 * 60 * 1000;

  const dailyBuckets: EarningsBucket[] = [];
  const dailyMap = new Map<string, EarningsBucket>();
  for (let offset = 6; offset >= 0; offset -= 1) {
    const dayDate = new Date(todayMidnight.getTime() - offset * msPerDay);
    const key = toLocalDayKey(dayDate);
    const label = offset === 0 ? 'اليوم' : offset === 1 ? 'أمس' : formatArabicWeekday(dayDate);
    const bucket: EarningsBucket = {
      key,
      label,
      sublabel: formatArabicShortDate(dayDate),
      ...makeEmptyTotals(),
    };
    dailyBuckets.push(bucket);
    dailyMap.set(key, bucket);
  }

  const weeklyLabels = ['منذ 3 أسابيع', 'منذ أسبوعين', 'الأسبوع السابق', 'الأسبوع الحالي'];
  const weeklyBuckets: EarningsBucket[] = [];
  for (let w = 3; w >= 0; w -= 1) {
    const startOffset = w * 7 + 6;
    const endOffset = w * 7;
    const startDate = new Date(todayMidnight.getTime() - startOffset * msPerDay);
    const endDate = new Date(todayMidnight.getTime() - endOffset * msPerDay);
    const idx = 3 - w;
    weeklyBuckets.push({
      key: `week-${w}`,
      label: weeklyLabels[idx],
      sublabel: `${formatArabicShortDate(startDate)} - ${formatArabicShortDate(endDate)}`,
      ...makeEmptyTotals(),
    });
  }

  const todayTotals = makeEmptyTotals();
  const thisWeekTotals = makeEmptyTotals();
  const allTimeTotals = makeEmptyTotals();

  for (const order of completed) {
    const gross = Number(order.finalPrice) || 0;
    const comm = Number(order.commissionAmount) || 0;
    const net =
      Number(order.driverNetAmount) > 0 ? Number(order.driverNetAmount) : Math.max(0, gross - comm);

    allTimeTotals.tripsCount += 1;
    allTimeTotals.grossFare += gross;
    allTimeTotals.commission += comm;
    allTimeTotals.netEarnings += net;

    const ts = order.completedAt || order.createdAt;
    if (!Number.isFinite(ts) || ts <= 0) continue;
    const parsed = new Date(ts);
    const completedMidnight = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
    const dayKey = toLocalDayKey(completedMidnight);
    const diffDays = Math.round((todayMidnight.getTime() - completedMidnight.getTime()) / msPerDay);

    if (dayKey === todayKey) {
      todayTotals.tripsCount += 1;
      todayTotals.grossFare += gross;
      todayTotals.commission += comm;
      todayTotals.netEarnings += net;
    }

    const dailyBucket = dailyMap.get(dayKey);
    if (dailyBucket) {
      dailyBucket.tripsCount += 1;
      dailyBucket.grossFare += gross;
      dailyBucket.commission += comm;
      dailyBucket.netEarnings += net;
    }

    if (diffDays >= 0 && diffDays < 7) {
      thisWeekTotals.tripsCount += 1;
      thisWeekTotals.grossFare += gross;
      thisWeekTotals.commission += comm;
      thisWeekTotals.netEarnings += net;
    }

    if (diffDays >= 0 && diffDays < 28) {
      const weekAge = Math.floor(diffDays / 7);
      const bucketIdx = 3 - weekAge;
      const weeklyBucket = weeklyBuckets[bucketIdx];
      if (weeklyBucket) {
        weeklyBucket.tripsCount += 1;
        weeklyBucket.grossFare += gross;
        weeklyBucket.commission += comm;
        weeklyBucket.netEarnings += net;
      }
    }
  }

  return {
    today: finalizeTotals(todayTotals),
    thisWeek: finalizeTotals(thisWeekTotals),
    allTime: finalizeTotals(allTimeTotals),
    daily: dailyBuckets.map((b) => ({ ...b, ...finalizeTotals(b) })),
    weekly: weeklyBuckets.map((b) => ({ ...b, ...finalizeTotals(b) })),
  };
}

function formatEgp(value: number): string {
  return value.toFixed(2);
}

export const DriverEarningsWidget: React.FC<DriverEarningsWidgetProps> = ({
  driverId,
  orders,
  apiBaseUrl,
}) => {
  const [period, setPeriod] = useState<BreakdownPeriod>('daily');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [serverEarnings, setServerEarnings] = useState<DriverEarningsSummary | null>(null);

  const localEarnings = useMemo(
    () => computeEarningsFromOrders(driverId, orders),
    [driverId, orders]
  );

  // Sync authoritative SQLite earnings aggregation when backend is reachable
  const completedCount = localEarnings.allTime.tripsCount;
  useEffect(() => {
    const cleanBase = (apiBaseUrl || '').trim().replace(/\/+$/, '');
    if (!cleanBase || !driverId) return;
    let cancelled = false;
    fetch(`${cleanBase}/api/drivers/${encodeURIComponent(driverId)}/earnings`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { earnings?: DriverEarningsSummary } | null) => {
        if (!cancelled && data?.earnings) {
          setServerEarnings(data.earnings);
        }
      })
      .catch(() => {
        // Fallback smoothly to local calculation
      });
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, driverId, completedCount]);

  // Use server totals if they reflect >= local completed trips; otherwise instant optimistic local state
  const earnings =
    serverEarnings && serverEarnings.allTime.tripsCount >= localEarnings.allTime.tripsCount
      ? serverEarnings
      : localEarnings;

  const buckets = useMemo(
    () => (period === 'daily' ? earnings.daily : earnings.weekly),
    [earnings, period]
  );

  const activeBucket = useMemo(() => {
    if (buckets.length === 0) return null;
    if (selectedKey) {
      const matched = buckets.find((b) => b.key === selectedKey);
      if (matched) return matched;
    }
    return buckets[buckets.length - 1];
  }, [buckets, selectedKey]);

  const maxNet = useMemo(
    () => (buckets.length === 0 ? 0 : Math.max(...buckets.map((b) => Math.max(0, b.netEarnings)))),
    [buckets]
  );

  const periodTotals = useMemo(
    () =>
      buckets.reduce(
        (acc, b) => ({
          tripsCount: acc.tripsCount + b.tripsCount,
          grossFare: acc.grossFare + b.grossFare,
          commission: acc.commission + b.commission,
          netEarnings: acc.netEarnings + b.netEarnings,
        }),
        { tripsCount: 0, grossFare: 0, commission: 0, netEarnings: 0 }
      ),
    [buckets]
  );

  return (
    <section
      aria-label="ملخص أرباح الكابتن"
      className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4"
    >
      {/* Header + Segmented Daily/Weekly Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <TrendingUp className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-extrabold text-slate-900">ملخص الأرباح والرحلات</h3>
            <p className="text-[11px] text-slate-500">صافي الأرباح بعد خصم العمولة</p>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="تبديل العرض اليومي والأسبوعي"
          className="inline-flex rounded-xl bg-slate-100 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={period === 'daily'}
            onClick={() => {
              setPeriod('daily');
              setSelectedKey(null);
            }}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition ${
              period === 'daily'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            <span>يومي (7 أيام)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={period === 'weekly'}
            onClick={() => {
              setPeriod('weekly');
              setSelectedKey(null);
            }}
            className={`inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold whitespace-nowrap transition ${
              period === 'weekly'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>أسبوعي (4 أسابيع)</span>
          </button>
        </div>
      </div>

      {/* Top 3 Summary KPI Cards */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/45 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-emerald-900">
            <span>صافي اليوم</span>
            <span className="font-mono tabular-nums text-emerald-700">
              {earnings.today.tripsCount} رحلة
            </span>
          </div>
          <div className="mt-1 font-mono text-lg font-extrabold text-emerald-700 tabular-nums">
            {formatEgp(earnings.today.netEarnings)}{' '}
            <span className="text-[11px] font-bold text-emerald-800">ج.م</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-600">
            <span>الأجرة:</span>
            <span className="font-mono font-semibold tabular-nums">
              {formatEgp(earnings.today.grossFare)} ج.م
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span>آخر 7 أيام</span>
            <span className="font-mono tabular-nums text-slate-700">
              {earnings.thisWeek.tripsCount} رحلة
            </span>
          </div>
          <div className="mt-1 font-mono text-lg font-extrabold text-slate-900 tabular-nums">
            {formatEgp(earnings.thisWeek.netEarnings)}{' '}
            <span className="text-[11px] font-bold text-slate-600">ج.م</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-600">
            <span>العمولة:</span>
            <span className="font-mono font-semibold text-rose-700 tabular-nums">
              -{formatEgp(earnings.thisWeek.commission)} ج.م
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
            <span className="inline-flex items-center gap-1">
              <Coins className="h-3 w-3 text-slate-500" />
              <span>الإجمالي</span>
            </span>
            <span className="font-mono tabular-nums text-slate-700">
              {earnings.allTime.tripsCount} رحلة
            </span>
          </div>
          <div className="mt-1 font-mono text-lg font-extrabold text-slate-900 tabular-nums">
            {formatEgp(earnings.allTime.netEarnings)}{' '}
            <span className="text-[11px] font-bold text-slate-600">ج.م</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[10px] text-slate-600">
            <span>العمولات:</span>
            <span className="font-mono font-semibold tabular-nums">
              {formatEgp(earnings.allTime.commission)} ج.م
            </span>
          </div>
        </div>
      </div>

      {/* Visual Proportional Bar Chart */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-slate-800">
            {period === 'daily' ? 'توزيع الأرباح اليومية' : 'توزيع الأرباح الأسبوعية'}
          </span>
          {activeBucket && (
            <span className="text-[11px] font-semibold text-slate-600">
              {activeBucket.label}:{' '}
              <strong className="font-mono text-emerald-700 tabular-nums">
                {formatEgp(activeBucket.netEarnings)} ج.م
              </strong>{' '}
              ({activeBucket.tripsCount} رحلة)
            </span>
          )}
        </div>

        <div
          className="mt-3 flex h-36 items-end justify-between gap-1.5 pt-4"
          role="list"
          aria-label={period === 'daily' ? 'رسم بياني للأرباح اليومية' : 'رسم بياني للأرباح الأسبوعية'}
        >
          {buckets.map((bucket) => {
            const isSelected = activeBucket?.key === bucket.key;
            const ratio = maxNet > 0 && bucket.netEarnings > 0 ? bucket.netEarnings / maxNet : 0;
            const heightPct = bucket.netEarnings > 0 ? Math.max(12, Math.round(ratio * 100)) : 5;

            return (
              <button
                key={bucket.key}
                type="button"
                onClick={() => setSelectedKey(bucket.key)}
                className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 focus:outline-none"
                aria-label={`${bucket.label} (${bucket.sublabel}): ${formatEgp(bucket.netEarnings)} جنيه`}
              >
                <span
                  className={`font-mono text-[10px] font-bold tabular-nums transition-colors ${
                    bucket.netEarnings > 0
                      ? isSelected
                        ? 'text-emerald-700'
                        : 'text-slate-600 group-hover:text-slate-900'
                      : 'text-slate-400'
                  }`}
                >
                  {bucket.netEarnings > 0 ? Math.round(bucket.netEarnings) : '0'}
                </span>

                <div className="flex h-20 w-full items-end justify-center px-0.5">
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full max-w-[36px] rounded-t-md transition-all ${
                      bucket.netEarnings <= 0
                        ? isSelected
                          ? 'bg-slate-300'
                          : 'bg-slate-200'
                        : isSelected
                          ? 'bg-emerald-600 ring-2 ring-emerald-200'
                          : 'bg-emerald-200 group-hover:bg-emerald-400'
                    }`}
                  />
                </div>

                <div className="w-full text-center">
                  <div
                    className={`truncate text-[11px] font-bold ${
                      isSelected ? 'text-emerald-800' : 'text-slate-700'
                    }`}
                  >
                    {bucket.label}
                  </div>
                  <div className="truncate font-mono text-[9px] text-slate-400 tabular-nums">
                    {bucket.sublabel}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Breakdown Table */}
      <div className="overflow-x-auto rounded-xl border border-slate-200">
        <table className="w-full text-right text-[11px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50 text-slate-500">
              <th className="px-2.5 py-2 font-semibold">الفترة</th>
              <th className="px-2 py-2 font-semibold">الرحلات</th>
              <th className="px-2 py-2 font-semibold">الأجرة</th>
              <th className="px-2 py-2 font-semibold">العمولة</th>
              <th className="px-2.5 py-2 font-semibold">الصافي</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...buckets].reverse().map((bucket) => {
              const isSelected = activeBucket?.key === bucket.key;
              return (
                <tr
                  key={bucket.key}
                  onClick={() => setSelectedKey(bucket.key)}
                  className={`cursor-pointer transition-colors ${
                    isSelected ? 'bg-emerald-50/50' : 'hover:bg-slate-50'
                  }`}
                >
                  <td className="px-2.5 py-2">
                    <div className="font-bold text-slate-900">{bucket.label}</div>
                    <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                      {bucket.sublabel}
                    </div>
                  </td>
                  <td className="px-2 py-2 font-mono font-semibold text-slate-700 tabular-nums">
                    {bucket.tripsCount}
                  </td>
                  <td className="px-2 py-2 font-mono text-slate-700 tabular-nums">
                    {formatEgp(bucket.grossFare)}
                  </td>
                  <td className="px-2 py-2 font-mono text-rose-700 tabular-nums">
                    {bucket.commission > 0 ? `-${formatEgp(bucket.commission)}` : '0.00'}
                  </td>
                  <td className="px-2.5 py-2 font-mono font-extrabold text-emerald-700 tabular-nums">
                    {formatEgp(bucket.netEarnings)} ج.م
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50 font-bold text-slate-900">
              <td className="px-2.5 py-2">
                {period === 'daily' ? 'إجمالي 7 أيام' : 'إجمالي 4 أسابيع'}
              </td>
              <td className="px-2 py-2 font-mono tabular-nums">{periodTotals.tripsCount}</td>
              <td className="px-2 py-2 font-mono tabular-nums">
                {formatEgp(periodTotals.grossFare)}
              </td>
              <td className="px-2 py-2 font-mono text-rose-700 tabular-nums">
                {periodTotals.commission > 0 ? `-${formatEgp(periodTotals.commission)}` : '0.00'}
              </td>
              <td className="px-2.5 py-2 font-mono text-emerald-700 tabular-nums">
                {formatEgp(periodTotals.netEarnings)} ج.م
              </td>
            </tr>
          </tfoot>
        </table>

        {earnings.allTime.tripsCount === 0 && (
          <div className="border-t border-slate-100 px-3 py-2.5 text-center text-[11px] text-slate-500">
            ستظهر تفاصيل الأرباح اليومية والأسبوعية بمجرد إنهاء أول مشوار لك.
          </div>
        )}
      </div>
    </section>
  );
};
