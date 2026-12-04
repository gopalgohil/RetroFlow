'use client';

import React, { useState, useEffect } from 'react';
import { Project } from '@/types/project';
import { OverviewKpiGrid } from './OverviewKpiGrid';
import { OverviewRecentRetros } from './OverviewRecentRetros';
import { OverviewContributors } from './OverviewContributors';

export interface OverviewTabProps {
  project: Project;
  onNavigateToTab: (tab: string) => void;
  canManageProject?: boolean;
  currentUserRole?: string;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  project,
  onNavigateToTab,
  canManageProject,
}) => {
  const [currentUser, setCurrentUser] = useState<{ email?: string; name?: string; role?: string } | null>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem('retroflow_user');
      if (saved) setCurrentUser(JSON.parse(saved));
    } catch {}
  }, []);

  const userEmail = currentUser?.email?.toLowerCase().trim();
  const isUserLead =
    canManageProject !== undefined
      ? canManageProject
      : Boolean(
          userEmail &&
            (project.lead?.email?.toLowerCase().trim() === userEmail ||
              project.members?.some(
                (m) => m.email?.toLowerCase().trim() === userEmail && m.role === 'Manager'
              ))
        );

  const activeSprint =
    (project.sprints || []).find((s) => s.status === 'active') ||
    (project.sprints || []).find((s) => {
      const endMs = s.endDate ? new Date(s.endDate).getTime() : 0;
      return endMs >= Date.now();
    }) ||
    project.activeSprint ||
    (project.sprints || [])[0];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <OverviewKpiGrid
        project={project}
        activeSprint={activeSprint}
        onViewUnassigned={() => onNavigateToTab('retros')}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <OverviewRecentRetros
          retrospectives={project.retrospectives}
          onViewAll={() => onNavigateToTab('retros')}
        />

        <OverviewContributors
          members={project.members}
          projectKey={project.key}
          canManageProject={Boolean(isUserLead)}
          onViewTeam={() => onNavigateToTab('team')}
        />
      </div>
    </div>
  );
};

export default OverviewTab;
