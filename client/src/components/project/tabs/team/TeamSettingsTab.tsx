'use client';

import React, { useState } from 'react';
import { Project } from '@/types/project';
import { TeamMembersList } from './TeamMembersList';
import { InviteMemberModal } from './InviteMemberModal';
import { ProjectGeneralSettings } from './ProjectGeneralSettings';
import { ProjectDangerZone } from './ProjectDangerZone';

export interface TeamSettingsTabProps {
  project: Project;
  onProjectUpdated: (updated: Project) => void;
  canManageProject?: boolean;
  canDeleteProject?: boolean;
  canEditSettings?: boolean;
  canArchiveProject?: boolean;
  canAddMembers?: boolean;
  canRemoveMembers?: boolean;
  canManageMembers?: boolean;
  currentUserRole?: string;
}

export const TeamSettingsTab: React.FC<TeamSettingsTabProps> = ({
  project,
  onProjectUpdated,
  canManageProject = false,
  canDeleteProject = false,
  canEditSettings,
  canArchiveProject,
  canAddMembers,
  canRemoveMembers,
  canManageMembers = false,
  currentUserRole = 'Developer',
}) => {
  const [isInviteOpen, setIsInviteOpen] = useState(false);
  const isAdmin = currentUserRole?.toLowerCase() === 'admin';

  return (
    <div className="space-y-8 animate-in fade-in duration-200">
      <TeamMembersList
        project={project}
        canManageProject={canAddMembers ?? canManageProject}
        canManageMembers={canManageMembers}
        canRemoveMembers={canRemoveMembers ?? canManageMembers}
        onInviteClick={() => setIsInviteOpen(true)}
        onProjectUpdated={onProjectUpdated}
        currentUserRole={currentUserRole}
        isAdmin={isAdmin}
      />

      <ProjectGeneralSettings
        project={project}
        canManageProject={canEditSettings ?? canManageProject}
        currentUserRole={currentUserRole}
        onProjectUpdated={onProjectUpdated}
      />

      <ProjectDangerZone
        project={project}
        canManageProject={(canArchiveProject ?? canManageProject) || canDeleteProject}
        canDeleteProject={canDeleteProject}
        onProjectUpdated={onProjectUpdated}
      />

      <InviteMemberModal
        isOpen={isInviteOpen}
        onClose={() => setIsInviteOpen(false)}
        project={project}
        onProjectUpdated={onProjectUpdated}
        currentUserRole={currentUserRole}
        isAdmin={isAdmin}
      />
    </div>
  );
};

export default TeamSettingsTab;
