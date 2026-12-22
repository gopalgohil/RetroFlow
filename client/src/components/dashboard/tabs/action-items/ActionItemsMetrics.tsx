'use client';

import React from 'react';
import { AlertTriangle, UserX, CheckCircle2 } from 'lucide-react';

export type ActionItemsQuickFilter = 'overdue' | 'dueSoon' | 'unassigned' | 'completed' | null;

interface ActionItemsMetricsProps {
  metrics: {
    total: number;
    todo: number;
    inProgress: number;
    inReview: number;
    done: number;
    completionRate: number;
  };
  attention: {
    overdue: number;
    dueSoon: number;
    unassigned: number;
  };
  activeQuickFilter?: ActionItemsQuickFilter;
  onQuickFilterChange?: (filter: ActionItemsQuickFilter) => void;
}

export const ActionItemsMetrics: React.FC<ActionItemsMetricsProps> = React.memo(
  ({ metrics, attention, activeQuickFilter = null, onQuickFilterChange }) => {
    const toggleFilter = (id: Exclude<ActionItemsQuickFilter, null>) => {
      if (!onQuickFilterChange) return;
      onQuickFilterChange(activeQuickFilter === id ? null : id);
    };

    const actionCards = [
      {
        id: 'overdue' as const,
        label: 'Overdue',
        value: attention.overdue,
        hint: 'Past due date',
        icon: AlertTriangle,
        tone: attention.overdue > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white',
        iconTone: 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400',
        activeRing: 'border-rose-400 dark:border-rose-500/70 ring-2 ring-rose-500/20 bg-rose-50/40 dark:bg-rose-950/20',
      },
      {
        id: 'unassigned' as const,
        label: 'Unassigned',
        value: attention.unassigned,
        hint: 'Needs an owner',
        icon: UserX,
        tone: 'text-slate-900 dark:text-white',
        iconTone: 'bg-slate-100 text-slate-600 dark:bg-white/[0.06] dark:text-slate-300',
        activeRing: 'border-[#5cb028] dark:border-[#88c958] ring-2 ring-[#5cb028]/20 dark:ring-[#88c958]/20 bg-[#eaf5e3]/40 dark:bg-[#88c958]/10',
      },
    ];

    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {actionCards.map((card) => {
          const Icon = card.icon;
          const isSelected = activeQuickFilter === card.id;
          return (
            <button
              key={card.id}
              type="button"
              onClick={() => toggleFilter(card.id)}
              aria-pressed={isSelected}
              className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
                isSelected
                  ? card.activeRing
                  : 'bg-white dark:bg-[#0e1015] border-slate-200/90 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20 hover:shadow-xs'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium text-slate-600 dark:text-slate-400">{card.label}</span>
                <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${card.iconTone}`}>
                  <Icon className="w-4 h-4" />
                </span>
              </div>
              <p className={`mt-1 text-2xl font-bold tabular-nums ${card.tone}`}>{card.value}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">{card.hint}</p>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => toggleFilter('completed')}
          aria-pressed={activeQuickFilter === 'completed'}
          className={`text-left p-4 rounded-xl border transition-all cursor-pointer ${
            activeQuickFilter === 'completed'
              ? 'border-[#5cb028] dark:border-[#88c958] ring-2 ring-[#5cb028]/20 dark:ring-[#88c958]/20 bg-[#eaf5e3]/40 dark:bg-[#88c958]/10'
              : 'bg-white dark:bg-[#0e1015] border-slate-200/90 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/20 hover:shadow-xs'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-medium text-slate-600 dark:text-slate-400">Completed</span>
            <span className="w-8 h-8 rounded-lg flex items-center justify-center bg-[#eaf5e3] text-[#3d8318] dark:bg-[#88c958]/15 dark:text-[#88c958]">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {metrics.done}
            <span className="text-base font-medium text-slate-400 dark:text-slate-500"> / {metrics.total}</span>
          </p>
          <div className="mt-1.5 flex items-center gap-2">
            <div className="flex-1 h-1.5 rounded-full bg-slate-100 dark:bg-white/[0.08] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#5cb028] dark:bg-[#88c958] transition-all duration-500"
                style={{ width: `${Math.min(100, Math.max(0, metrics.completionRate))}%` }}
              />
            </div>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {metrics.completionRate}%
            </span>
          </div>
        </button>
      </div>
    );
  }
);

ActionItemsMetrics.displayName = 'ActionItemsMetrics';
