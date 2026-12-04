'use client';

import { useMemo, useCallback } from 'react';
import { RetroBoard, StickyCard } from '@/types/retro';

export interface UseRetroPermissionsParams {
  currentUser: {
    id?: string;
    name?: string;
    email?: string;
    role?: string;
    projectRole?: string;
    isGuest?: boolean;
  } | null;
  currentAuthorName: string;
  verifiedGuestEmail: string | null;
  retro: RetroBoard | null;
}

export function useRetroPermissions({
  currentUser,
  currentAuthorName,
  verifiedGuestEmail,
  retro,
}: UseRetroPermissionsParams) {
  // Dynamic permissions from the Roles & Permissions matrix (sent with the board).
  // When absent (older cached data), the legacy role rules below are used.
  const boardPerms = retro?.myPermissions;
  const hasDynamic = Array.isArray(boardPerms);
  const hasPerm = useCallback((key: string) => Boolean(boardPerms?.includes(key)), [boardPerms]);

  const isBoardCreator = useMemo(() => {
    if (!currentUser || !retro?.createdBy) return false;
    if (typeof retro.createdBy === 'object') {
      const creator = retro.createdBy as { _id?: string; email?: string };
      return creator._id === currentUser.id || (!!creator.email && creator.email === currentUser.email);
    }
    return String(retro.createdBy) === String(currentUser.id);
  }, [currentUser, retro?.createdBy]);

  const legacyCanExportToSprint = useMemo(() => {
    if (!currentUser) return false;
    const role = (currentUser.role || '').toLowerCase().trim();
    const email = (currentUser.email || '').toLowerCase().trim();

    if (role === 'admin') return true;

    const projRole = (currentUser.projectRole || '').toLowerCase().trim();
    if (
      projRole === 'manager' ||
      projRole === 'project lead' ||
      role === 'manager' ||
      role === 'project lead' ||
      role === 'team lead' ||
      role.includes('lead') ||
      role.includes('manager')
    ) {
      return true;
    }

    if (retro?.createdBy) {
      if (typeof retro.createdBy === 'object') {
        const creator = retro.createdBy as any;
        if (creator._id === currentUser.id || creator.email === currentUser.email) {
          return true;
        }
      } else if (String(retro.createdBy) === String(currentUser.id)) {
        return true;
      }
    }

    if (retro?.project) {
      const projLeadEmail = retro.project.lead?.email?.toLowerCase().trim();
      if (projLeadEmail && projLeadEmail === email) {
        return true;
      }
      const member = retro.project.members?.find(
        (m: any) => (m.email || '').toLowerCase().trim() === email
      );
      if (member) {
        const mRole = (member.role || '').toLowerCase().trim();
        if (mRole === 'manager' || mRole.includes('lead') || mRole.includes('manager')) {
          return true;
        }
      }
    }

    return false;
  }, [currentUser, retro?.createdBy, retro?.project]);

  const canExportToSprint = hasDynamic
    ? Boolean(currentUser) && (isBoardCreator || hasPerm('action_items.export'))
    : legacyCanExportToSprint;

  // Facilitator = can run the session (end / reopen) and manage everyone's cards.
  const isFacilitator = hasDynamic
    ? Boolean(currentUser) && (isBoardCreator || hasPerm('retros.end_session'))
    : legacyCanExportToSprint;

  const isGuest = useMemo(() => {
    if (currentUser?.isGuest) return true;
    if (verifiedGuestEmail && !currentUser?.id) return true;

    if (typeof window !== 'undefined') {
      const token = localStorage.getItem('retroflow_token');
      if (!token || token.startsWith('guest-token-')) {
        return true;
      }
    }

    if (!currentUser?.id && !currentUser?.role) {
      return true;
    }

    return false;
  }, [currentUser, verifiedGuestEmail]);

  const effectiveUserRole = useMemo(() => {
    if (!currentUser) {
      return 'Developer';
    }

    const emailLower = (currentUser.email || '').toLowerCase().trim();
    const wsRole = (currentUser.role || '').toLowerCase().trim();
    const projRole = currentUser.projectRole?.trim();

    if (wsRole === 'admin') return 'Admin';

    if (retro?.project) {
      const leadEmail = (retro.project.lead?.email || '').toLowerCase().trim();
      if (leadEmail && leadEmail === emailLower) return 'Manager';

      if (Array.isArray(retro.project.members)) {
        const member = retro.project.members.find(
          (m: any) => (m.email || '').toLowerCase().trim() === emailLower
        );
        if (member?.role && member.role !== 'Unassigned') {
          return member.role;
        }
      }
    }

    if (projRole && projRole !== 'Unassigned' && projRole.toLowerCase() !== 'member') {
      return projRole;
    }

    return 'Developer';
  }, [currentUser, retro?.project]);

  const canMoveCrossColumn = useMemo(() => {
    if (!currentUser) return false;
    if (hasDynamic) return isBoardCreator || hasPerm('cards.move');
    const wsRole = (currentUser.role || '').toLowerCase().trim();
    const projRole = (currentUser.projectRole || '').toLowerCase().trim();
    const effective = (effectiveUserRole || '').toLowerCase().trim();

    if (wsRole === 'admin' || effective === 'admin') return true;

    if (
      wsRole === 'manager' ||
      wsRole === 'project lead' ||
      wsRole === 'team lead' ||
      wsRole.includes('manager') ||
      wsRole.includes('lead') ||
      projRole === 'manager' ||
      projRole === 'project lead' ||
      projRole.includes('manager') ||
      projRole.includes('lead') ||
      effective === 'manager' ||
      effective.includes('lead')
    ) {
      return true;
    }

    if (canExportToSprint) return true;

    return false;
  }, [currentUser, effectiveUserRole, canExportToSprint, hasDynamic, isBoardCreator, hasPerm]);

  const isAuthorOfCard = useCallback(
    (card: StickyCard) => {
      if (
        currentUser?.email &&
        card.authorEmail &&
        currentUser.email.trim().toLowerCase() === card.authorEmail.trim().toLowerCase()
      ) {
        return true;
      }
      if (
        card.author &&
        currentAuthorName &&
        card.author.trim().toLowerCase() === currentAuthorName.trim().toLowerCase()
      ) {
        return true;
      }
      return false;
    },
    [currentUser?.email, currentAuthorName]
  );

  const canEditCard = useCallback(
    (card: StickyCard) => {
      if (!hasDynamic) return isAuthorOfCard(card);
      if (isAuthorOfCard(card)) return isBoardCreator || hasPerm('cards.update');
      return isBoardCreator || hasPerm('cards.edit_others');
    },
    [isAuthorOfCard, hasDynamic, isBoardCreator, hasPerm]
  );

  const canDeleteCard = useCallback(
    (card: StickyCard) => {
      if (!hasDynamic) return isFacilitator || isAuthorOfCard(card);
      if (isBoardCreator || hasPerm('cards.delete_others')) return true;
      return isAuthorOfCard(card) && hasPerm('cards.delete');
    },
    [isFacilitator, isAuthorOfCard, hasDynamic, isBoardCreator, hasPerm]
  );

  const canManageCard = canDeleteCard;

  return {
    canExportToSprint,
    isFacilitator,
    isGuest,
    effectiveUserRole,
    canMoveCrossColumn,
    isAuthorOfCard,
    canEditCard,
    canDeleteCard,
    canManageCard,
  };
}

export default useRetroPermissions;
