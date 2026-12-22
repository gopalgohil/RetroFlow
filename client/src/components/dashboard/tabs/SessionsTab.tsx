'use client';

import React from 'react';
import { RetroBoard } from '@/types/retro';
import { SessionList } from '../SessionList';
import { SessionsSkeleton } from '../skeletons/SessionsSkeleton';

interface SessionsTabProps {
  sessions: RetroBoard[];
  isLoading: boolean;
  activeSessionsCount: number;
  onLaunch: (session: RetroBoard) => void;
  onEdit: (session: RetroBoard) => void;
  onDelete: (sessionId: string) => Promise<void>;
  onToggleStatus?: (session: RetroBoard) => Promise<void>;
  onCreateNew: () => void;
  isAdmin?: boolean;
  user?: { name?: string; email?: string; role?: string; projectRole?: string } | null;
  searchQuery?: string;
  onSearchChange?: (query: string) => void;
}

export const SessionsTab: React.FC<SessionsTabProps> = ({
  sessions,
  isLoading,
  activeSessionsCount,
  onLaunch,
  onEdit,
  onDelete,
  onToggleStatus,
  onCreateNew,
  isAdmin = true,
  user,
  searchQuery,
  onSearchChange,
}) => {
  if (isLoading && sessions.length === 0 && !searchQuery) {
    return <SessionsSkeleton />;
  }

  const firstName = user?.name ? user.name.split(' ')[0] : 'there';

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div>
        <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
          Retrospective Sessions
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Welcome back, {firstName}.{' '}
          {isAdmin
            ? 'Track live retros, feedback and follow-ups across your projects.'
            : 'Join live retros, share feedback and vote on action items.'}
        </p>
      </div>

      <SessionList
        sessions={sessions}
        onLaunch={onLaunch}
        onEdit={onEdit}
        onDelete={onDelete}
        onToggleStatus={onToggleStatus}
        onCreateNew={onCreateNew}
        isLoading={isLoading}
        isAdmin={isAdmin}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
      />
    </div>
  );
};

export default SessionsTab;
