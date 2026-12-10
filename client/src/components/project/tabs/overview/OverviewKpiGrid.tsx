'use client';

import React from 'react';
import { AlertTriangle, Clock, CheckCircle2, UserX } from 'lucide-react';
import { BacklogItem, Project, Sprint } from '@/types/project';
import { MetricCard } from '@/components/ui';

export interface OverviewKpiGridProps {
  project?: Project;
  activeSprint?: Sprint;
  /** Opens the tab where unassigned items can be given an owner. */
  onViewUnassigned?: () => void;
}

const isUnassigned = (item: BacklogItem) => {
  const name = (item.assignee?.name || '').trim().toLowerCase();
  const email = (item.assignee?.email || '').trim();
  return !email && (!name || name === 'unassigned');
};

const isOverdueItem = (item: BacklogItem, todayMs: number) =>
  Boolean(item.dueDate) && item.status !== 'done' && new Date(item.dueDate as string).getTime() < todayMs;

export const OverviewKpiGrid: React.FC<OverviewKpiGridProps> = ({
  project,
  activeSprint,
  onViewUnassigned,
}) => {
  // Every action item in the project, across all sprints (an item lives in one sprint at a time;
  // de-duplicate by id just in case).
  const allItems = React.useMemo(() => {
    const byId = new Map<string, BacklogItem>();
    for (const sprint of project?.sprints || []) {
      for (const item of sprint.items || []) {
        if (item?.id && !byId.has(item.id)) byId.set(item.id, item);
      }
    }
    return Array.from(byId.values());
  }, [project?.sprints]);

  const todayMs = new Date().setHours(0, 0, 0, 0);
  // Action cards on retro boards that nobody owns yet. They are real work, just not committed to a
  // sprint backlog, so they count towards the totals and the Unassigned card.
  const boardUnassigned = (project?.retrospectives || []).reduce(
    (sum, r) => sum + (r.unassignedCardsCount || 0),
    0
  );
  const overall = {
    total: allItems.length + boardUnassigned,
    todo: allItems.filter((i) => i.status === 'todo' || !i.status).length,
    inProgress: allItems.filter((i) => i.status === 'in_progress').length,
    inReview: allItems.filter((i) => i.status === 'in_review').length,
    done: allItems.filter((i) => i.status === 'done').length,
  };
  // Unassigned = still open and nobody owns it.
  const unassignedBacklog = allItems.filter((i) => i.status !== 'done' && isUnassigned(i));
  const unassignedOverdue = unassignedBacklog.filter((i) => isOverdueItem(i, todayMs)).length;
  const unassignedCount = unassignedBacklog.length + boardUnassigned;

  // Dynamically link with the active or matching retrospective to ensure timeline dates and remaining days are 100% synchronized
  const linkedRetro = project?.retrospectives?.find((r) => {
    if (!activeSprint) return false;
    const sMatch = activeSprint.name?.match(/\d+/);
    const sNum = activeSprint.number || (sMatch ? parseInt(sMatch[0], 10) : null);
    const rMatch = (r.sprintName || r.title || '').match(/\d+/);
    const rNum = rMatch ? parseInt(rMatch[0], 10) : null;
    return Boolean(sNum && rNum && sNum === rNum);
  }) || project?.retrospectives?.find((r) => r.status === 'active');

  const effectiveStartDate = linkedRetro?.startDate || activeSprint?.startDate;
  const effectiveEndDate = linkedRetro?.endDate || activeSprint?.endDate;

  const totalSprintDays = effectiveStartDate && effectiveEndDate
    ? Math.max(
        1,
        Math.ceil(
          (new Date(effectiveEndDate).getTime() - new Date(effectiveStartDate).getTime()) / (1000 * 60 * 60 * 24)
        )
      )
    : (activeSprint?.daysLeft && activeSprint.daysLeft > 0 ? activeSprint.daysLeft : 14);

  const rawRemaining = effectiveEndDate
    ? Math.ceil((new Date(effectiveEndDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    : (activeSprint?.daysLeft ?? 0);

  const hasNewerActiveSprint = (project?.sprints || []).some(
    (s) => s.status === 'active' && (s.number || 0) > (activeSprint?.number || 0)
  );
  const isExpired = rawRemaining <= 0;
  const isTrulyCompleted = hasNewerActiveSprint || isExpired;
  const daysRemaining = activeSprint && !isTrulyCompleted ? Math.max(0, Math.min(totalSprintDays, rawRemaining)) : 0;

  // Sprint is still active but its end date has passed: show it as ended instead of "0 Days remaining".
  const isOverdue = Boolean(activeSprint && effectiveEndDate && isExpired && !hasNewerActiveSprint);
  const daysOverdue = Math.max(0, -rawRemaining);
  const overdueLabel = daysOverdue === 0 ? 'today' : `${daysOverdue} day${daysOverdue !== 1 ? 's' : ''} ago`;

  const timelineValue = !activeSprint
    ? 'No Sprint'
    : isOverdue
      ? 'Ended'
      : `${daysRemaining} Day${daysRemaining !== 1 ? 's' : ''}`;
  const timelineUnit = !activeSprint ? '' : isOverdue ? overdueLabel : 'remaining';

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">

      <MetricCard
        title="Sprint Timeline"
        value={isOverdue ? <span className="text-rose-600 dark:text-rose-400">{timelineValue}</span> : timelineValue}
        unit={timelineUnit}
        icon={isOverdue ? <AlertTriangle className="w-4 h-4" /> : <Clock className="w-4 h-4" />}
        variant={isOverdue ? 'danger' : activeSprint ? 'indigo' : 'default'}
        progress={
          activeSprint
            ? {
                current: activeSprint.completedStoryPoints ?? 0,
                total: activeSprint.totalStoryPoints || 1,
                label: activeSprint.name ? activeSprint.name.split(' - ')[0] : (linkedRetro?.title || 'Sprint Active'),
              }
            : undefined
        }
        subtitle={
          !activeSprint ? (
            'No active sprint running for this project.'
          ) : isOverdue ? (
            <span className="text-rose-600 dark:text-rose-400 font-medium">
              Sprint end date has passed. Complete the sprint or extend its end date from Sprints &amp; Retros.
            </span>
          ) : undefined
        }
      />

      <MetricCard
        title="Overall Action Items"
        value={`${overall.done} / ${overall.total}`}
        unit="completed"
        icon={<CheckCircle2 className="w-4 h-4" />}
        variant={overall.total > 0 && overall.done === overall.total ? 'success' : 'indigo'}
        progress={
          overall.total > 0
            ? { current: overall.done, total: overall.total, label: 'All sprints' }
            : undefined
        }
        subtitle={
          overall.total === 0
            ? 'No action items in this project yet.'
            : `${overall.todo} To Do · ${overall.inProgress} In Progress · ${overall.inReview} In Review · ${overall.done} Done${boardUnassigned > 0 ? ` · ${boardUnassigned} on board, not yet assigned` : ''}`
        }
      />

      <MetricCard
        title="Unassigned Action Items"
        value={
          unassignedCount > 0 ? (
            <span className="text-amber-600 dark:text-amber-400">{unassignedCount}</span>
          ) : (
            0
          )
        }
        unit={unassignedCount === 1 ? 'item' : 'items'}
        icon={<UserX className="w-4 h-4" />}
        variant={unassignedCount > 0 ? 'warning' : 'success'}
        onClick={unassignedCount > 0 ? onViewUnassigned : undefined}
        subtitle={
          unassignedCount === 0 ? undefined : (
            <>
              Need an owner
              {unassignedOverdue > 0 && (
                <span className="text-rose-600 dark:text-rose-400 font-medium"> · {unassignedOverdue} overdue</span>
              )}
              {onViewUnassigned && (
                <span className="block mt-1 font-semibold text-[#3d8318] dark:text-[#88c958]">Assign now →</span>
              )}
            </>
          )
        }
      />
    </div>
  );
};

export default OverviewKpiGrid;
