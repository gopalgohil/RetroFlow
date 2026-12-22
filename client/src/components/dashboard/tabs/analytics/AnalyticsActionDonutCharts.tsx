'use client';

import React, { useMemo } from 'react';
import { RetroTrendItem } from './types';

interface AnalyticsActionDonutChartsProps {
  retros: RetroTrendItem[];
  selectedYear: number;
}

interface DonutSlice {
  label: string;
  count: number;
  pct: number;
  color: string;
}

const DonutCard: React.FC<{
  title: string;
  total: number;
  slices: DonutSlice[];
}> = ({ title, total, slices }) => {
  const radius = 66;
  const strokeWidth = 26;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    if (total === 0) return [];
    let accumulatedPct = 0;
    return slices
      .filter((s) => s.count > 0)
      .map((s) => {
        const fraction = s.count / total;
        const dashLength = fraction * circumference;
        const dashOffset = -accumulatedPct * circumference;
        accumulatedPct += fraction;
        return {
          ...s,
          dashArray: `${dashLength} ${circumference}`,
          dashOffset,
        };
      });
  }, [slices, total, circumference]);

  return (
    <div className="p-6 sm:p-7 rounded-2xl bg-white dark:bg-[#0e1015] border border-slate-200/80 dark:border-white/[0.08] shadow-xs">
      <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
        {title}
      </h3>

      <div className="mt-6 flex flex-col sm:flex-row items-center gap-7 sm:gap-10">
        <div className="relative w-44 h-44 sm:w-52 sm:h-52 shrink-0 flex items-center justify-center">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 180 180">
            <circle
              cx="90"
              cy="90"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth={strokeWidth}
              className="text-slate-100 dark:text-white/[0.06]"
            />
            {segments.map((seg) => (
              <circle
                key={seg.label}
                cx="90"
                cy="90"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={seg.dashArray}
                strokeDashoffset={seg.dashOffset}
                className="transition-all duration-500"
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tabular-nums leading-none">
              {total}
            </span>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-1.5">
              action items
            </span>
          </div>
        </div>

        <div className="flex-1 w-full space-y-3">
          {slices.map((slice) => (
            <div key={slice.label} className="flex items-center gap-3 text-sm">
              <span
                className="w-3 h-3 rounded-sm shrink-0"
                style={{ backgroundColor: slice.color }}
              />
              <span className="text-slate-600 dark:text-slate-300">
                {slice.label}:{' '}
                <strong className="font-bold text-slate-900 dark:text-white tabular-nums">
                  {slice.count}
                </strong>{' '}
                <span className="text-slate-400 dark:text-slate-500 tabular-nums">
                  ({slice.pct}%)
                </span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export const AnalyticsActionDonutCharts: React.FC<AnalyticsActionDonutChartsProps> = ({
  retros,
  selectedYear,
}) => {
  const { total, prioritySlices, roleSlices } = useMemo(() => {
    const yearRetros = (retros || []).filter((r) => {
      const y = r.year || (r.date ? new Date(r.date).getFullYear() : selectedYear);
      return y === selectedYear;
    });

    const allItems = yearRetros.flatMap((r) => r.actionItems || []);
    const count = allItems.length;

    let high = 0;
    let medium = 0;
    let low = 0;

    let qa = 0;
    let devops = 0;
    let manager = 0;
    let developer = 0;

    allItems.forEach((item) => {
      const p = (item.priority || 'medium').toLowerCase();
      if (p === 'high' || p === 'critical') high += 1;
      else if (p === 'low') low += 1;
      else medium += 1;

      const role = (item.assignedToRole || '').toLowerCase();
      if (role.includes('qa') || role.includes('test')) qa += 1;
      else if (role.includes('devops') || role.includes('dev-ops')) devops += 1;
      else if (role.includes('manager') || role.includes('lead') || role.includes('admin')) manager += 1;
      else if (item.assignedToName || role.includes('dev')) developer += 1;
    });

    const pct = (val: number, denom: number) =>
      denom > 0 ? Math.round((val / denom) * 100) : 0;

    const pSlices: DonutSlice[] = [
      { label: 'High', count: high, pct: pct(high, count), color: '#EF4444' },
      { label: 'Medium', count: medium, pct: pct(medium, count), color: '#F59E0B' },
      { label: 'Low', count: low, pct: pct(low, count), color: '#10B981' },
    ];

    const roleTotal = qa + devops + manager + developer;
    const rSlices: DonutSlice[] = [
      { label: 'QA', count: qa, pct: pct(qa, roleTotal), color: '#3B82F6' },
      { label: 'Dev-ops', count: devops, pct: pct(devops, roleTotal), color: '#8B5CF6' },
      { label: 'Manager', count: manager, pct: pct(manager, roleTotal), color: '#F59E0B' },
      { label: 'Developer', count: developer, pct: pct(developer, roleTotal), color: '#10B981' },
    ];

    return {
      total: count,
      prioritySlices: pSlices,
      roleSlices: rSlices,
    };
  }, [retros, selectedYear]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      <DonutCard
        title="Action items by priority"
        total={total}
        slices={prioritySlices}
      />
      <DonutCard
        title="Action items by role"
        total={roleSlices.reduce((acc, s) => acc + s.count, 0)}
        slices={roleSlices}
      />
    </div>
  );
};
