'use client';

import React from 'react';
import { AlertTriangle, Clock, CheckCircle2, Users } from 'lucide-react';
import { Project, Sprint } from '@/types/project';
import { MetricCard } from '@/components/ui';

export interface OverviewKpiGridProps {
  project?: Project;
  activeSprint?: Sprint;
  totalTasks: number;
  completedTasks: number;
  todoTasks: number;
  totalMembers: number;
  leadRoleLabel: string;
  leadDisplayName: string;
}

export const OverviewKpiGrid: React.FC<OverviewKpiGridProps> = ({
  project,
  activeSprint,
  totalTasks,
  completedTasks,
  todoTasks,
  totalMembers,
  leadRoleLabel,
  leadDisplayName,
}) => {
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
        title="Tasks Progress"
        value={activeSprint ? `${completedTasks} / ${totalTasks}` : '0 / 0'}
        unit="completed"
        icon={<CheckCircle2 className="w-4 h-4" />}
        variant={activeSprint && completedTasks === totalTasks && totalTasks > 0 ? 'success' : 'indigo'}
        progress={
          activeSprint
            ? {
                current: completedTasks,
                total: totalTasks || 1,
                label: `${totalTasks} sprint items`,
              }
            : undefined
        }
        subtitle={
          !activeSprint
            ? 'No active sprint in progress.'
            : totalTasks === 0
            ? 'No tasks assigned in this sprint yet.'
            : `${todoTasks} remaining task${todoTasks !== 1 ? 's' : ''} in active cycle.`
        }
      />

      <MetricCard
        title="Team Roster"
        value={totalMembers}
        unit={`contributor${totalMembers !== 1 ? 's' : ''}`}
        icon={<Users className="w-4 h-4" />}
        variant="violet"
        subtitle={`${leadRoleLabel}: ${leadDisplayName}`}
      />
    </div>
  );
};

export default OverviewKpiGrid;
