'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  CheckCircle2,
  ArrowRight,
  Sparkles,
  Layers,
  Check,
  User,
  ListFilter,
  ShieldAlert,
  ChevronDown,
  AlertTriangle,
  AlertCircle,
  Plus,
  X,
  Calendar,
} from 'lucide-react';
import { RetroTopic, StickyCard } from '@/types/retro';
import { useRetroProjectIntegration } from '@/hooks/useRetroProjectIntegration';
import { api, ENDPOINTS } from '@/lib/api';
import { Modal } from '@/components/ui';
import { useRoleLabel } from '@/hooks/useAssignableRoles';

export interface EndSessionExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  retroId: string;
  retroTitle: string;
  cards: StickyCard[];
  topics?: RetroTopic[];
  projectId?: string | null;
  projectKey?: string | null;
  sprintId?: string | null;
  sprintName?: string | null;
  retroStartDate?: string | null;
  retroEndDate?: string | null;
  onSessionEnded?: () => void;
  mode?: 'export_only' | 'end_and_export';
  canExport?: boolean;
  currentUser?: any;
  onCardsExported?: (updatedCards: StickyCard[]) => void;
}

interface ItemConfig {
  assigneeName: string;
  storyPoints: number;
  priority: 'low' | 'medium' | 'high' | 'critical';
  dueDate?: string;
}

export const EndSessionExportModal: React.FC<EndSessionExportModalProps> = ({
  isOpen,
  onClose,
  retroId,
  retroTitle,
  cards,
  topics,
  projectId,
  projectKey,
  sprintId,
  sprintName,
  retroStartDate,
  retroEndDate,
  onSessionEnded,
  mode = 'end_and_export',
  canExport = true,
  onCardsExported,
}) => {
  const {
    projects: allProjects,
    isExporting,
    exportSuccess,
    exportedCount,
    lastExportedSprint,
    getSuggestedSprint,
    exportActionItems,
    resetExportState,
  } = useRetroProjectIntegration();

  // Only offer projects this user may export to. The board's own project always stays, so the
  // default target never silently switches to a different project.
  const projects = useMemo(
    () =>
      allProjects.filter(
        (p) =>
          !p.myPermissions ||
          p.myPermissions.includes('action_items.export') ||
          Boolean(projectId && (p.id === projectId || (p as any)._id === projectId)) ||
          Boolean(projectKey && p.key?.toUpperCase() === projectKey.toUpperCase())
      ),
    [allProjects, projectId, projectKey]
  );

  const actionCards = useMemo(() => {
    const actionTopicIds = new Set<string>();
    (topics || []).forEach((t) => {
      const titleLower = (t.title || '').toLowerCase();
      if (
        titleLower.includes('action') ||
        t.icon === 'target' ||
        (t.topicId && t.topicId.toLowerCase().includes('action'))
      ) {
        actionTopicIds.add(t.topicId);
      }
    });

    return cards.filter((c) => {
      if (c.topicId && actionTopicIds.has(c.topicId)) {
        return true;
      }
      const textLower = (c.text || '').toLowerCase().trim();
      if (
        textLower.startsWith('action:') ||
        textLower.startsWith('[action]') ||
        textLower.startsWith('todo:')
      ) {
        return true;
      }
      if (c.topicId && c.topicId.toLowerCase().includes('action')) {
        return true;
      }
      return false;
    });
  }, [cards, topics]);

  const roleLabel = useRoleLabel();
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [selectedSprintId, setSelectedSprintId] = useState<string>('');

  const [selectedCardIds, setSelectedCardIds] = useState<string[]>([]);

  const [itemConfigs, setItemConfigs] = useState<Record<string, ItemConfig>>({});

  useEffect(() => {
    if (projects.length === 0) return;

    let targetProj = projects[0];
    if (projectId || projectKey) {
      const matched = projects.find(
        (p) =>
          (projectId && (p.id === projectId || (p as any)._id === projectId)) ||
          (projectKey && p.key?.toUpperCase() === projectKey.toUpperCase())
      );
      if (matched) targetProj = matched;
    }
    setSelectedProjectId(targetProj.id);

    const match = (sprintName || '').match(/sprint\s*(\d+)/i) || (retroTitle || '').match(/sprint\s*(\d+)/i) || (sprintName || retroTitle || '').match(/\d+/);
    const currentSprintNum = match ? parseInt(match[1] || match[0], 10) : 1;

    // By default, target the active sprint in the project
    let targetSprint = targetProj.sprints?.find((s) => s.status === 'active');
    if (!targetSprint && sprintId) {
      targetSprint = targetProj.sprints?.find((s) => s.id === sprintId && s.status !== 'completed');
    }
    if (!targetSprint) {
      targetSprint = targetProj.sprints?.find(
        (s) =>
          s.status !== 'completed' &&
          (s.number === currentSprintNum || s.name.toLowerCase().includes(`sprint ${currentSprintNum}`))
      );
    }
    if (!targetSprint) {
      targetSprint = targetProj.sprints?.find((s) => s.status !== 'completed') || targetProj.sprints?.[0];
    }

    if (targetSprint) {
      setSelectedSprintId(targetSprint.id);
    }
  }, [projects, projectId, projectKey, sprintId, sprintName, retroTitle, getSuggestedSprint, isOpen]);

  const selectedProject = useMemo(() => {
    return projects.find((p) => p.id === selectedProjectId) || projects[0];
  }, [projects, selectedProjectId]);

  const assignableMembers = useMemo(() => {
    if (!selectedProject) return [];
    const list = [...(selectedProject.members || [])];
    if (selectedProject.lead && !list.some((m) => m.email?.toLowerCase() === selectedProject.lead.email?.toLowerCase())) {
      list.unshift({
        id: selectedProject.lead.id || 'lead',
        name: selectedProject.lead.name,
        email: selectedProject.lead.email,
        role: 'Project Lead',
        avatar: selectedProject.lead.avatar || selectedProject.lead.name.slice(0, 2).toUpperCase(),
      });
    }
    return list;
  }, [selectedProject]);

  const unassignedActionCards = useMemo(() => {
    return actionCards.filter(
      (c) => !(c.assignedTo?.name || c.assignedSprintName || c.isExportedToActionItems)
    );
  }, [actionCards]);

  useEffect(() => {
    if (actionCards.length > 0) {
      const ids = unassignedActionCards.map((c) => c.id);
      setSelectedCardIds(ids);

      const initialConfigs: Record<string, ItemConfig> = {};
      actionCards.forEach((c) => {
        let defaultAssignee = c.assignedTo?.name || '';
        const mention = (c.text || '').match(/@([a-zA-Z0-9._-]+)/);
        if (!defaultAssignee && mention) {
          const handle = mention[1].toLowerCase().trim();
          const matched = assignableMembers.find(
            (m) =>
              m.name.toLowerCase() === handle ||
              m.email.toLowerCase() === handle ||
              m.email.split('@')[0].toLowerCase() === handle
          );
          defaultAssignee = matched ? matched.name : mention[1];
        }

        initialConfigs[c.id] = {
          assigneeName: defaultAssignee,
          storyPoints: 3,
          priority: 'high',
        };
      });
      setItemConfigs(initialConfigs);
    } else {
      setSelectedCardIds([]);
    }
  }, [actionCards, isOpen, assignableMembers, unassignedActionCards]);

  const suggestedSprint = useMemo(() => {
    return selectedProject ? getSuggestedSprint(selectedProject.id) : null;
  }, [selectedProject, getSuggestedSprint]);

  const nextSprint = useMemo(() => {
    const match = (sprintName || '').match(/sprint\s*(\d+)/i) || (retroTitle || '').match(/sprint\s*(\d+)/i) || (sprintName || retroTitle || '').match(/\d+/);
    const retroSprintNum = match ? parseInt(match[1] || match[0], 10) : (selectedProject?.retrospectives?.length || 1);
    const nextSprintNum = retroSprintNum + 1;

    // Next sprint dates derived from retroEndDate: sequential start following day after retroEndDate
    const ref = retroEndDate ? new Date(retroEndDate) : new Date();
    const nextStart = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate() + 1));
    const cadenceDays =
      selectedProject?.cadence === '1_week' ? 7 : selectedProject?.cadence === '3_weeks' ? 21 : 14;
    const nextEnd = new Date(nextStart.getTime() + cadenceDays * 86400000);
    const totalDays = Math.max(1, Math.ceil((nextEnd.getTime() - nextStart.getTime()) / 86400000));
    const now = new Date();
    const rawDiff = Math.ceil((nextEnd.getTime() - now.getTime()) / 86400000);
    const daysLeft = Math.max(1, Math.min(totalDays, rawDiff));

    return {
      id: `sprint-auto-${nextSprintNum}`,
      projectId: selectedProject?.id || '',
      name: `Sprint ${nextSprintNum} - Execution & Backlog`,
      number: nextSprintNum,
      status: 'pending' as const,
      startDate: nextStart.toISOString().split('T')[0],
      endDate: nextEnd.toISOString().split('T')[0],
      goal: `Sprint ${nextSprintNum} deliverables and retrospective action items.`,
      daysLeft,
      totalStoryPoints: 0,
      completedStoryPoints: 0,
      openBlockers: 0,
      items: [],
    };
  }, [retroTitle, sprintName, selectedProject, retroEndDate]);

  const sprintOptions = useMemo(() => {
    // Only non-completed sprints (prioritizing active and upcoming/pending sprints)
    const availableSprints = (selectedProject?.sprints || []).filter(
      (s) => s.status !== 'completed'
    );

    const list = [...availableSprints];
    // If no active or pending sprints exist, provide the auto-generated next sprint
    if (
      list.length === 0 &&
      nextSprint &&
      !list.some((s) => s.id === nextSprint.id || (nextSprint.number && s.number === nextSprint.number))
    ) {
      list.push(nextSprint);
    }
    return list;
  }, [selectedProject, nextSprint]);

  const currentSprint = useMemo(() => {
    if (!sprintOptions || sprintOptions.length === 0) return nextSprint;

    const targetId = selectedSprintId || suggestedSprint?.id;
    return (
      sprintOptions.find((s) => s.id === targetId && s.status !== 'completed') ||
      sprintOptions.find((s) => s.status === 'active') ||
      sprintOptions.find((s) => s.id === targetId) ||
      sprintOptions.find((s) => s.status === 'pending' || s.status === 'upcoming') ||
      sprintOptions[0]
    );
  }, [sprintOptions, selectedSprintId, suggestedSprint, nextSprint]);

  const sprintMinDate = currentSprint?.startDate ? currentSprint.startDate.split('T')[0] : '';
  const sprintMaxDate = currentSprint?.endDate ? currentSprint.endDate.split('T')[0] : '';

  const [isProjectDropdownOpen, setIsProjectDropdownOpen] = useState(false);
  const projectDropdownRef = useRef<HTMLDivElement>(null);

  const [isSprintDropdownOpen, setIsSprintDropdownOpen] = useState(false);
  const sprintDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (projectDropdownRef.current && !projectDropdownRef.current.contains(e.target as Node)) {
        setIsProjectDropdownOpen(false);
      }
      if (sprintDropdownRef.current && !sprintDropdownRef.current.contains(e.target as Node)) {
        setIsSprintDropdownOpen(false);
      }
    };
    if (isProjectDropdownOpen || isSprintDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isProjectDropdownOpen, isSprintDropdownOpen]);

  const handleToggleCard = (cardId: string) => {
    const card = actionCards.find((c) => c.id === cardId);
    if (card?.assignedTo?.name || card?.assignedSprintName || card?.isExportedToActionItems) {
      return;
    }
    setSelectedCardIds((prev) =>
      prev.includes(cardId) ? prev.filter((id) => id !== cardId) : [...prev, cardId]
    );
  };

  const handleToggleSelectAll = () => {
    const unassignedIds = unassignedActionCards.map((c) => c.id);
    if (selectedCardIds.length === unassignedIds.length) {
      setSelectedCardIds([]);
    } else {
      setSelectedCardIds(unassignedIds);
    }
  };

  const handleUpdateItemConfig = (
    cardId: string,
    updates: Partial<ItemConfig>
  ) => {
    setItemConfigs((prev) => ({
      ...prev,
      [cardId]: {
        ...(prev[cardId] || { assigneeName: '', storyPoints: 3, priority: 'high' }),
        ...updates,
      },
    }));
  };

  const [isEndingOnly, setIsEndingOnly] = useState(false);
  const [sessionEndedSuccess, setSessionEndedSuccess] = useState(false);
  const [showNoActionConfirm, setShowNoActionConfirm] = useState(false);

  const isEmptyBoard = (cards || []).length === 0;

  const executeCompleteWithoutItems = async () => {
    setIsEndingOnly(true);
    try {
      if (onSessionEnded) {
        await onSessionEnded();
      } else {
        await api.put(`${ENDPOINTS.RETROS}/${retroId}`, { status: 'completed' });
      }
      setSessionEndedSuccess(true);
      setShowNoActionConfirm(false);
    } catch (err: any) {
      alert('Failed to complete session: ' + (err.message || 'Unknown error'));
    } finally {
      setIsEndingOnly(false);
    }
  };

  const handleExportAndCommit = async () => {
    if (!canExport) {
      alert('Access Denied: Only Project Lead, Managers, or Workspace Admins can export action items or end this session.');
      return;
    }

    if (mode === 'end_and_export' && isEmptyBoard) {
      alert('Cannot complete an empty retrospective session. No feedback cards have been submitted yet.');
      return;
    }

    if (mode === 'end_and_export' && selectedCardIds.length === 0) {
      if (!showNoActionConfirm) {
        setShowNoActionConfirm(true);
        return;
      }
      await executeCompleteWithoutItems();
      return;
    }

    if (!selectedProject || selectedCardIds.length === 0) return;
    const sprintIdToUse =
      selectedSprintId || currentSprint?.id || suggestedSprint?.id || selectedProject.sprints[0]?.id;

    const itemsToExport = actionCards
      .filter((c) => selectedCardIds.includes(c.id))
      .map((c) => {
        const cfg = itemConfigs[c.id] || { assigneeName: '', storyPoints: 3, priority: 'high' };
        const matchedMember = assignableMembers.find(
          (m) =>
            m.name.toLowerCase() === cfg.assigneeName.toLowerCase() ||
            m.email.toLowerCase() === cfg.assigneeName.toLowerCase() ||
            m.email.split('@')[0].toLowerCase() === cfg.assigneeName.toLowerCase()
        );

        return {
          id: c.id,
          text: c.text,
          storyPoints: cfg.storyPoints,
          priority: cfg.priority,
          dueDate: cfg.dueDate || currentSprint?.endDate || undefined,
          assignee: matchedMember
            ? {
                name: matchedMember.name,
                email: matchedMember.email,
                avatar: matchedMember.avatar,
              }
            : cfg.assigneeName
            ? { name: cfg.assigneeName, avatar: cfg.assigneeName.slice(0, 2).toUpperCase() }
            : undefined,
        };
      });

    if (sprintMinDate) {
      const sStartMs = new Date(sprintMinDate).getTime();

      for (const item of itemsToExport) {
        if (item.dueDate) {
          const itemDue = item.dueDate.split('T')[0];
          const dueMs = new Date(itemDue).getTime();
          if (dueMs < sStartMs) {
            alert(`Due date for "${item.text.slice(0, 35)}..." cannot be earlier than sprint start date (${sprintMinDate}).`);
            return;
          }
        }
      }
    }

    const exportResult = await exportActionItems({
      projectId: selectedProject.id,
      sprintId: sprintIdToUse,
      retroId,
      retroTitle,
      actionCards: itemsToExport,
    });
    if (!exportResult.success) return;

    const targetSprintObj = selectedProject.sprints?.find((s) => s.id === sprintIdToUse);
    const updatedCardsList = cards.map((c) => {
      const it = itemsToExport.find(
        (exp) => exp.id === c.id || (exp as any).cardId === c.id || exp.id === c.cardId
      );
      if (it) {
        return {
          ...c,
          assignedTo: it.assignee,
          assignedSprintName: targetSprintObj?.name || 'Sprint Backlog',
          isExportedToActionItems: true,
        };
      }
      return c;
    });

    itemsToExport.forEach((it) => {
      const originalCard = cards.find((c) => c.id === it.id || c.cardId === it.id);
      if (originalCard) {
        originalCard.assignedTo = it.assignee;
        originalCard.assignedSprintName = targetSprintObj?.name || 'Sprint Backlog';
        originalCard.isExportedToActionItems = true;
      }
    });

    onCardsExported?.(updatedCardsList);

    if (onSessionEnded && mode === 'end_and_export') {
      try {
        await onSessionEnded();
      } catch {}
    }
  };

  const handleClose = () => {
    setIsSprintDropdownOpen(false);
    setIsEndingOnly(false);
    setShowNoActionConfirm(false);
    setSessionEndedSuccess(false);
    resetExportState();
    onClose();
  };

  const isAllSelected =
    actionCards.length > 0 && selectedCardIds.length === actionCards.length;

  const isAnySuccess = exportSuccess || sessionEndedSuccess;

  const isCompactMode =
    (isEmptyBoard && mode === 'end_and_export') ||
    (showNoActionConfirm && mode === 'end_and_export') ||
    isAnySuccess;

  const renderFooter = () => {
    if (isEmptyBoard && mode === 'end_and_export') {
      return (
        <button
          type="button"
          onClick={handleClose}
          className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold transition-all cursor-pointer shadow-xs"
        >
          Return to Board
        </button>
      );
    }

    if (showNoActionConfirm && mode === 'end_and_export') {
      return (
        <>
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={executeCompleteWithoutItems}
            disabled={isEndingOnly}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-all cursor-pointer shadow-xs disabled:opacity-50"
          >
            {isEndingOnly ? 'Ending...' : 'End Anyway'}
          </button>
        </>
      );
    }

    if (isAnySuccess) {
      return (
        <>
          {exportedCount > 0 && selectedProject && (
            <Link
              href={`/projects/${selectedProject.id}?tab=sprints`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#5cb028] hover:bg-[#4e9921] text-white text-xs font-bold transition-all shadow-xs dark:bg-[#88c958] dark:hover:bg-[#76b846] dark:text-[#08090a]"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Sprint Backlog</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
          >
            Close
          </button>
        </>
      );
    }

    return (
      <>
        <button
          type="button"
          onClick={handleClose}
          className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={handleExportAndCommit}
          disabled={
            isExporting ||
            isEndingOnly ||
            !canExport ||
            (mode === 'export_only' && selectedCardIds.length === 0)
          }
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#5cb028] hover:bg-[#4e9921] text-white text-xs font-bold shadow-md shadow-[#5cb028]/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer dark:bg-[#88c958] dark:hover:bg-[#76b846] dark:text-[#08090a]"
        >
          <Sparkles className="w-4 h-4 text-white dark:text-[#08090a]" />
          <span>
            {isExporting || isEndingOnly
              ? 'Processing...'
              : !canExport
              ? 'Export Restricted'
              : mode === 'end_and_export'
              ? selectedCardIds.length > 0
                ? `End Session & Export (${selectedCardIds.length}) Items`
                : 'End Session & Complete'
              : selectedCardIds.length > 0
              ? `Export (${selectedCardIds.length}) Items to Sprint`
              : unassignedActionCards.length === 0
              ? 'All Items Already Exported'
              : 'Select Items to Export'}
          </span>
        </button>
      </>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      maxWidth={isCompactMode ? 'sm' : 'xl'}
      showCloseButton={!isCompactMode}
      title={
        !isCompactMode
          ? mode === 'export_only'
            ? 'Select & Export Action Items'
            : 'End Session & Export to Sprint'
          : undefined
      }
      description={
        !isCompactMode
          ? mode === 'export_only'
            ? 'Select action items to commit into the sprint backlog.'
            : 'Select which action items to commit into the sprint backlog and assign developers.'
          : undefined
      }
      icon={!isCompactMode ? <Sparkles className="w-5 h-5 text-white dark:text-[#08090a]" /> : undefined}
      footer={renderFooter()}
    >
      {isEmptyBoard && mode === 'end_and_export' ? (
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5 stroke-[2]" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                Board is Empty
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Please add feedback cards before ending this session.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : showNoActionConfirm && mode === 'end_and_export' ? (
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-200/80 dark:border-amber-800/60 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5 stroke-[2]" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                No Action Items
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                No action items were selected. End this session anyway?
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : isAnySuccess ? (
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 dark:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-200/80 dark:border-emerald-800/60 flex items-center justify-center shrink-0">
              <Check className="w-5 h-5 stroke-[2.5]" />
            </div>
            <div className="space-y-1">
              <h4 className="text-base font-bold text-slate-900 dark:text-white leading-tight">
                Session Completed
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {exportedCount > 0 ? (
                  <>
                    {exportedCount} action item{exportedCount > 1 ? 's' : ''} exported to{' '}
                    <strong className="text-slate-800 dark:text-slate-200">{selectedProject?.name}</strong>.
                  </>
                ) : (
                  'The retrospective session has ended successfully.'
                )}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
            title="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {!canExport && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-xs flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Export Restricted (Manager / Lead Only)</p>
                <p className="text-amber-700 dark:text-amber-300/80 text-[11px] mt-0.5">
                  Only Workspace Admins, Project Managers, and Team Leads can export retrospective action items to the sprint backlog.
                </p>
              </div>
            </div>
          )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-[#12151c] border border-slate-200/90 dark:border-white/[0.08]">
              <div className="space-y-1 relative" ref={projectDropdownRef}>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Target Project
                </label>

                <button
                  type="button"
                  onClick={() => {
                    setIsProjectDropdownOpen((prev) => !prev);
                    setIsSprintDropdownOpen(false);
                  }}
                  className={`w-full px-3 py-2 bg-white dark:bg-[#141720] border rounded-xl text-xs font-semibold cursor-pointer flex items-center justify-between gap-2 transition-all ${
                    isProjectDropdownOpen
                      ? 'border-[#88c958] ring-2 ring-[#88c958]/25 shadow-xs'
                      : 'border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.15]'
                  }`}
                  aria-expanded={isProjectDropdownOpen}
                >
                  <span className="truncate text-slate-900 dark:text-white font-bold">
                    {selectedProject ? `${selectedProject.name} (${selectedProject.key})` : 'Select project'}
                  </span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
                      isProjectDropdownOpen ? 'rotate-180 text-[#88c958]' : ''
                    }`}
                  />
                </button>

                {isProjectDropdownOpen && (
                  <div className="absolute z-50 top-full left-0 right-0 w-full mt-1.5 bg-white dark:bg-[#161a23] border border-slate-200 dark:border-white/[0.1] rounded-xl shadow-2xl p-1.5 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                    <div className="max-h-[210px] overflow-y-auto space-y-0.5 pr-0.5 overscroll-contain">
                      {projects.length === 0 ? (
                        <div className="px-3 py-3 text-center text-xs text-slate-400">
                          No projects available
                        </div>
                      ) : (
                        projects.map((proj) => {
                          const isSelected = proj.id === selectedProjectId;
                          return (
                            <button
                              key={proj.id}
                              type="button"
                              onClick={() => {
                                setSelectedProjectId(proj.id);
                                const sugg = getSuggestedSprint(proj.id);
                                setSelectedSprintId(sugg?.id || proj.sprints[0]?.id || '');
                                setIsProjectDropdownOpen(false);
                                setIsSprintDropdownOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-between gap-2 cursor-pointer ${
                                isSelected
                                  ? 'bg-[#88c958]/15 text-[#3d8318] dark:text-[#88c958] font-bold'
                                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-white/[0.05]'
                              }`}
                            >
                              <span className="truncate">{proj.name} ({proj.key})</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-[#5cb028] dark:text-[#88c958] shrink-0" />}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1 relative" ref={sprintDropdownRef}>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                  Target Sprint
                </label>

                <button
                  type="button"
                  onClick={() => setIsSprintDropdownOpen((prev) => !prev)}
                  className={`w-full px-3 py-2 bg-white dark:bg-[#141720] border rounded-xl text-xs font-semibold cursor-pointer flex items-center justify-between gap-2 transition-all ${
                    isSprintDropdownOpen
                      ? 'border-[#88c958] ring-2 ring-[#88c958]/25 shadow-xs'
                      : 'border-slate-200 dark:border-white/[0.08] hover:border-slate-300 dark:hover:border-white/[0.15]'
                  }`}
                  aria-expanded={isSprintDropdownOpen}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    {currentSprint ? (
                      <>
                        <span
                          className={`w-2 h-2 rounded-full shrink-0 ${
                            currentSprint.status === 'active'
                              ? 'bg-emerald-500 animate-pulse ring-2 ring-emerald-500/20'
                              : (currentSprint.status === 'pending' || currentSprint.status === 'upcoming')
                              ? 'bg-amber-500'
                              : 'bg-slate-400'
                          }`}
                        />
                        <span className="truncate text-slate-900 dark:text-white font-bold" title={currentSprint.name}>
                          {currentSprint.name}
                        </span>
                      </>
                    ) : (
                      <span className="text-slate-400 dark:text-slate-500">No sprint available</span>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 shrink-0 ${
                      isSprintDropdownOpen ? 'rotate-180 text-[#88c958]' : ''
                    }`}
                  />
                </button>

                {isSprintDropdownOpen && (
                  <div className="absolute z-50 top-full left-0 right-0 sm:right-0 sm:left-auto sm:min-w-[340px] w-full mt-1.5 bg-white dark:bg-[#161a23] border border-slate-200 dark:border-white/[0.1] rounded-xl shadow-2xl p-1.5 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
                    <div className="max-h-[220px] overflow-y-auto space-y-1 pr-0.5 overscroll-contain">
                      {sprintOptions.length === 0 ? (
                        <div className="px-3 py-3 text-center text-xs text-slate-400">
                          No sprints found in this project
                        </div>
                      ) : (
                        sprintOptions.map((sp) => {
                          const isSelected = sp.id === currentSprint?.id;
                          return (
                            <button
                              key={sp.id}
                              type="button"
                              onClick={() => {
                                setSelectedSprintId(sp.id);
                                setIsSprintDropdownOpen(false);
                              }}
                              className={`w-full text-left p-2.5 rounded-lg transition-all flex items-center justify-between gap-2.5 cursor-pointer border ${
                                isSelected
                                  ? 'bg-[#88c958]/10 border-[#88c958]/30 dark:bg-[#88c958]/15 text-slate-900 dark:text-white'
                                  : 'border-transparent hover:bg-slate-100 dark:hover:bg-white/[0.05] text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              <div className="min-w-0 flex-1 space-y-1">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {sp.name}
                                  </span>
                                  <span
                                    className={`text-[9px] font-extrabold uppercase px-1.5 py-0.5 rounded tracking-wider ${
                                      sp.status === 'active'
                                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                        : (sp.status === 'pending' || sp.status === 'upcoming')
                                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                        : 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border border-slate-500/30'
                                    }`}
                                  >
                                    {sp.status === 'upcoming' ? 'pending' : sp.status}
                                  </span>
                                </div>

                                <div className="flex items-center gap-2 text-[10px] text-slate-500 dark:text-slate-400 font-medium">
                                  {sp.startDate && sp.endDate ? (
                                    <span>
                                      {sp.startDate} → {sp.endDate}
                                    </span>
                                  ) : (
                                    <span>Sprint #{sp.number || 1}</span>
                                  )}
                                  {(() => {
                                    if (sp.status === 'completed') {
                                      return <span>• Completed</span>;
                                    }
                                    const sStart = sp.startDate ? new Date(sp.startDate).getTime() : 0;
                                    const sEnd = sp.endDate ? new Date(sp.endDate).getTime() : 0;
                                    const totalDays = sStart && sEnd ? Math.max(1, Math.round((sEnd - sStart) / 86400000) + 1) : 14;

                                    if (sp.status === 'pending' || sp.status === 'upcoming') {
                                      return <span>• {totalDays}d duration</span>;
                                    }

                                    // Active sprint: capped to total sprint duration so future calendar dates don't show unrealistic numbers
                                    const rawRemaining = sp.endDate
                                      ? Math.ceil((new Date(sp.endDate).getTime() - Date.now()) / 86400000)
                                      : (sp.daysLeft ?? totalDays);
                                    const daysRemaining = Math.max(1, Math.min(totalDays, rawRemaining));
                                    return <span>• {daysRemaining}d left</span>;
                                  })()}
                                  {Array.isArray(sp.items) && (
                                    <span>• {sp.items.length} items</span>
                                  )}
                                </div>
                              </div>

                              {isSelected && (
                                <div className="w-5 h-5 rounded-full bg-[#88c958] text-white flex items-center justify-center shrink-0">
                                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                                </div>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <ListFilter className="w-3.5 h-3.5 text-[#88c958]" />
                    Select Action Items to Export ({selectedCardIds.length}/{unassignedActionCards.length})
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#eaf5e3] dark:bg-[#88c958]/20 text-[#3d8318] dark:text-[#88c958] border border-[#cdeac0] dark:border-[#88c958]/30">
                    {selectedCardIds.length} Selected
                  </span>
                </div>
                {unassignedActionCards.length > 0 && (
                  <button
                    type="button"
                    onClick={handleToggleSelectAll}
                    className="text-[11px] font-semibold text-[#3d8318] dark:text-[#88c958] hover:underline cursor-pointer"
                  >
                    {selectedCardIds.length === unassignedActionCards.length ? 'Deselect All' : 'Select All'}
                  </button>
                )}
              </div>

              <div className="max-h-64 overflow-y-auto space-y-2 p-1.5 border border-slate-200 dark:border-white/[0.08] rounded-2xl bg-white dark:bg-[#0e1015]">
                {actionCards.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-400 dark:text-slate-500 space-y-1">
                    <p className="font-semibold text-slate-600 dark:text-slate-300">No action items found on board.</p>
                    <p>Only cards created under the &quot;Action Items&quot; column can be exported to the sprint backlog.</p>
                    {mode === 'end_and_export' && (
                      <p className="text-[#3d8318] dark:text-[#88c958] font-bold pt-1.5">
                        You can still end this retrospective session by clicking &quot;End Session &amp; Complete&quot; below.
                      </p>
                    )}
                  </div>
                ) : (
                  actionCards.map((card) => {
                    const isAlreadyAssigned = Boolean(
                      card.assignedTo?.name || card.assignedSprintName || card.isExportedToActionItems
                    );
                    const isSelected = selectedCardIds.includes(card.id) && !isAlreadyAssigned;
                    const cfg = itemConfigs[card.id] || {
                      assigneeName: card.assignedTo?.name || '',
                      storyPoints: 3,
                      priority: 'high',
                    };

                    return (
                      <div
                        key={card.id}
                        className={`p-3 rounded-xl border transition-all space-y-2.5 ${
                          isAlreadyAssigned
                            ? 'bg-slate-100/70 dark:bg-white/[0.02] border-slate-200/80 dark:border-white/[0.06] opacity-60'
                            : isSelected
                            ? 'bg-[#eaf5e3]/40 dark:bg-[#88c958]/10 border-[#cdeac0]/90 dark:border-[#88c958]/30 shadow-2xs'
                            : 'bg-slate-50/50 dark:bg-[#12151c]/40 border-slate-200/70 dark:border-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            disabled={isAlreadyAssigned}
                            onChange={() => !isAlreadyAssigned && handleToggleCard(card.id)}
                            className={`mt-1 w-4 h-4 rounded text-[#88c958] border-slate-300 dark:border-white/20 dark:bg-[#141720] focus:ring-[#88c958] ${
                              isAlreadyAssigned ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
                            }`}
                            title={isAlreadyAssigned ? 'This action item is already assigned/exported' : 'Select to export'}
                          />

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className={`text-xs font-bold leading-snug ${
                                isAlreadyAssigned
                                  ? 'text-slate-500 dark:text-slate-400'
                                  : isSelected
                                  ? 'text-slate-900 dark:text-white'
                                  : 'text-slate-700 dark:text-slate-300'
                              }`}>
                                {card.text}
                              </p>
                              {isAlreadyAssigned && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20 text-[10px] font-bold">
                                  <Check className="w-2.5 h-2.5" />
                                  Assigned to: {card.assignedTo?.name || 'Assigned'} {card.assignedSprintName ? `(${card.assignedSprintName})` : ''}
                                </span>
                              )}
                            </div>
                            {card.author && (
                              <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
                                Raised by: <span className="font-semibold text-slate-600 dark:text-slate-300">{card.author}</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {isSelected && !isAlreadyAssigned && (
                          <div className="flex flex-wrap items-center gap-2 pl-7 pt-1 border-t border-[#cdeac0]/80 dark:border-white/[0.08]">
                            <div className="flex items-center gap-1.5">
                              <User className="w-3 h-3 text-slate-400 dark:text-slate-500" />
                              <select
                                value={cfg.assigneeName}
                                onChange={(e) =>
                                  handleUpdateItemConfig(card.id, {
                                    assigneeName: e.target.value,
                                  })
                                }
                                className="px-2 py-1 bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/[0.08] rounded-lg text-[11px] text-slate-800 dark:text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#88c958] cursor-pointer"
                              >
                                <option value="" className="dark:bg-[#141720]">Unassigned</option>
                                {assignableMembers.map((m) => (
                                  <option key={m.id || m.email || m.name} value={m.name} className="dark:bg-[#141720]">
                                    {m.name} ({roleLabel(m.role)})
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-1.5">
                              <select
                                value={cfg.priority}
                                onChange={(e) =>
                                  handleUpdateItemConfig(card.id, {
                                    priority: e.target.value as any,
                                  })
                                }
                                className="px-2 py-1 bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/[0.08] rounded-lg text-[11px] text-slate-800 dark:text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#88c958] cursor-pointer capitalize"
                              >
                                {(['low', 'medium', 'high', 'critical'] as const).map((p) => (
                                  <option key={p} value={p} className="dark:bg-[#141720]">
                                    {p} Priority
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div
                              className="flex items-center gap-1.5"
                              title={
                                'Task Deadline (Can be set to any future date, including next month)'
                              }
                            >
                              <Calendar className="w-3 h-3 text-slate-400 dark:text-slate-500 shrink-0" />
                              <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 select-none">
                                Due:
                              </span>
                              <input
                                type="date"
                                min={sprintMinDate || undefined}
                                value={cfg.dueDate || sprintMaxDate || ''}
                                onChange={(e) =>
                                  handleUpdateItemConfig(card.id, {
                                    dueDate: e.target.value,
                                  })
                                }
                                className="px-2 py-1 bg-white dark:bg-[#141720] border border-slate-200 dark:border-white/[0.08] rounded-lg text-[11px] text-slate-800 dark:text-slate-200 font-semibold focus:outline-none focus:ring-1 focus:ring-[#88c958] cursor-pointer"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        )}
    </Modal>
  );
};

export default EndSessionExportModal;
