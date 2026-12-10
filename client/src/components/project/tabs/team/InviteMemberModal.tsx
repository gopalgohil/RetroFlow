'use client';

import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { UserPlus, ChevronDown, Check } from 'lucide-react';
import { Project, ProjectMemberRole } from '@/types/project';
import { ProjectApiService, MembersApiService } from '@/services/projectApi';
import { Modal } from '@/components/ui';
import { validateEmailAddress } from '@/lib/validations/auth';
import { getErrorMessage } from '@/lib/notify';
import { useAssignableRoles } from '@/hooks/useAssignableRoles';

export interface InviteMemberModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: Project;
  onProjectUpdated: (updated: Project) => void;
  currentUserRole?: string;
  isAdmin?: boolean;
}

const DEFAULT_WORKSPACE_MEMBERS: Array<{ id: string; name: string; email: string }> = [];

export const InviteMemberModal: React.FC<InviteMemberModalProps> = ({
  isOpen,
  onClose,
  project,
  onProjectUpdated,
  currentUserRole,
  isAdmin,
}) => {
  const [isAdminUser, setIsAdminUser] = useState(
    isAdmin ?? (currentUserRole?.toLowerCase() === 'admin')
  );
  const { options: roleOptions } = useAssignableRoles(isAdminUser);

  useEffect(() => {
    if (isAdmin !== undefined) {
      setIsAdminUser(isAdmin);
      return;
    }
    if (currentUserRole) {
      setIsAdminUser(currentUserRole.toLowerCase() === 'admin');
      return;
    }
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem('retroflow_user');
        if (saved) {
          const u = JSON.parse(saved);
          setIsAdminUser(u?.role?.toLowerCase() === 'admin');
        }
      } catch {}
    }
  }, [isAdmin, currentUserRole, isOpen]);

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<ProjectMemberRole>('Developer');
  const [inviteError, setInviteError] = useState('');
  const [workspaceMembers, setWorkspaceMembers] = useState(DEFAULT_WORKSPACE_MEMBERS);
  const [selectedWorkspaceMemberEmail, setSelectedWorkspaceMemberEmail] = useState('');
  const [isManualInvite, setIsManualInvite] = useState(false);
  const [isMemberDropdownOpen, setIsMemberDropdownOpen] = useState(false);
  const [dropdownRect, setDropdownRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const memberTriggerRef = useRef<HTMLButtonElement>(null);
  const memberMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setIsMemberDropdownOpen(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isMemberDropdownOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        memberTriggerRef.current?.contains(target) ||
        memberMenuRef.current?.contains(target)
      ) {
        return;
      }
      setIsMemberDropdownOpen(false);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMemberDropdownOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isMemberDropdownOpen]);

  const toggleMemberDropdown = () => {
    if (isMemberDropdownOpen) {
      setIsMemberDropdownOpen(false);
      return;
    }
    if (memberTriggerRef.current) {
      const rect = memberTriggerRef.current.getBoundingClientRect();
      setDropdownRect({ top: rect.bottom + 4, left: rect.left, width: rect.width });
    }
    setIsMemberDropdownOpen(true);
  };

  const selectedMemberObj = workspaceMembers.find(
    (m) => m.email.toLowerCase() === selectedWorkspaceMemberEmail.toLowerCase()
  );

  useEffect(() => {
    if (!isOpen) return;
    MembersApiService.getWorkspaceMembers()
      .then((raw) => {
        const map = new Map<string, any>();
        raw.forEach((m: any) => {
          if (m.email) {
            map.set(m.email.toLowerCase(), {
              id: m.id || m._id || m.email,
              name: m.name || m.email.split('@')[0],
              email: m.email,
            });
          }
        });
        DEFAULT_WORKSPACE_MEMBERS.forEach((d) => {
          if (!map.has(d.email.toLowerCase())) map.set(d.email.toLowerCase(), d);
        });
        const list = Array.from(map.values());
        setWorkspaceMembers(list);
        const unadded = list.find(
          (m) => !project.members?.some((x) => x.email.toLowerCase() === m.email.toLowerCase())
        );
        if (unadded) {
          setSelectedWorkspaceMemberEmail(unadded.email);
          setInviteName(unadded.name);
          setInviteEmail(unadded.email);
        }
      })
      .catch(() => {
        setWorkspaceMembers(DEFAULT_WORKSPACE_MEMBERS);
        const unadded = DEFAULT_WORKSPACE_MEMBERS.find(
          (m) => !project.members?.some((x) => x.email.toLowerCase() === m.email.toLowerCase())
        );
        if (unadded) {
          setSelectedWorkspaceMemberEmail(unadded.email);
          setInviteName(unadded.name);
          setInviteEmail(unadded.email);
        }
      });
  }, [isOpen, project.members]);

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteName.trim() || !inviteEmail.trim()) {
      setInviteError('Please fill in both name and email.');
      return;
    }
    const emailCheck = validateEmailAddress(inviteEmail.trim());
    if (!emailCheck.isValid) {
      setInviteError(emailCheck.error || 'Please enter a valid email address.');
      return;
    }

    try {
      const updated = await ProjectApiService.addMember(project.id, {
        name: inviteName.trim(),
        email: inviteEmail.trim().toLowerCase(),
        role: inviteRole,
      });
      if (updated) onProjectUpdated(updated);
    } catch (err) {
      setInviteError(getErrorMessage(err, 'Failed to add member. Please try again.'));
      return;
    }

    setInviteName('');
    setInviteEmail('');
    setInviteRole('Developer');
    setInviteError('');
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Add Team Member to ${project.key}`}
      description="Grant workspace collaboration permissions"
      icon={<UserPlus className="w-5 h-5" />}
      maxWidth="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-white/[0.08] text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleInviteSubmit}
            className="px-4 py-2 rounded-xl bg-[#5cb028] hover:bg-[#4e9921] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer dark:bg-[#88c958] dark:hover:bg-[#76b349] dark:text-[#08090a]"
          >
            Add Team Member
          </button>
        </>
      }
    >
      <form onSubmit={handleInviteSubmit} className="space-y-4">
        {!isManualInvite ? (
          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">
              Select Workspace Member
            </label>
            <button
              ref={memberTriggerRef}
              type="button"
              onClick={toggleMemberDropdown}
              aria-haspopup="listbox"
              aria-expanded={isMemberDropdownOpen}
              className="w-full px-3 py-2 bg-slate-50 dark:bg-[#12151c] border border-slate-200 dark:border-white/[0.08] rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-[#88c958] flex items-center justify-between gap-2 cursor-pointer text-left"
            >
              <span className="truncate">
                {selectedMemberObj
                  ? `${selectedMemberObj.name} (${selectedMemberObj.email})`
                  : workspaceMembers.length === 0
                  ? 'Loading members...'
                  : 'Select a workspace member'}
              </span>
              <ChevronDown
                className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${
                  isMemberDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isMemberDropdownOpen &&
              dropdownRect &&
              typeof document !== 'undefined' &&
              createPortal(
                <div
                  ref={memberMenuRef}
                  role="listbox"
                  style={{
                    position: 'fixed',
                    top: dropdownRect.top,
                    left: dropdownRect.left,
                    width: dropdownRect.width,
                  }}
                  className="z-[9999] max-h-[256px] overflow-y-auto rounded-xl bg-white dark:bg-[#12151c] border border-slate-200 dark:border-white/[0.12] shadow-xl dark:shadow-[0_10px_30px_rgba(0,0,0,0.65)] py-1"
                >
                  {workspaceMembers.map((m) => {
                    const isAlreadyMember = project.members?.some(
                      (p) => p.email.toLowerCase() === m.email.toLowerCase()
                    );
                    const isSelected =
                      m.email.toLowerCase() === selectedWorkspaceMemberEmail.toLowerCase();
                    return (
                      <button
                        key={m.email}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        disabled={isAlreadyMember}
                        onClick={() => {
                          setSelectedWorkspaceMemberEmail(m.email);
                          setInviteName(m.name);
                          setInviteEmail(m.email);
                          setIsMemberDropdownOpen(false);
                        }}
                        className={`w-full h-8 px-3 text-xs text-left flex items-center justify-between gap-2 transition-colors ${
                          isAlreadyMember
                            ? 'text-slate-400 dark:text-slate-500 cursor-not-allowed'
                            : isSelected
                            ? 'bg-sky-600 text-white font-semibold cursor-pointer'
                            : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-white/[0.06] cursor-pointer'
                        }`}
                      >
                        <span className="truncate">
                          {m.name} ({m.email}) {isAlreadyMember ? '— Already Added' : ''}
                        </span>
                        {isSelected && !isAlreadyMember && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>,
                document.body
              )}
            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setIsManualInvite(true);
                  setInviteName('');
                  setInviteEmail('');
                }}
                className="text-[11px] text-[#88c958] hover:text-[#76b349] hover:underline font-medium cursor-pointer"
              >
                + Or enter custom name & email
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">Full Name</label>
              <input
                type="text"
                required
                placeholder="e.g. Jordan Hayes"
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#12151c] border border-slate-200 dark:border-white/[0.08] rounded-xl text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">Email</label>
              <input
                type="email"
                required
                placeholder="jordan.h@example.com"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 dark:bg-[#12151c] border border-slate-200 dark:border-white/[0.08] rounded-xl text-xs text-slate-900 dark:text-white"
              />
            </div>

            <div className="pt-0.5">
              <button
                type="button"
                onClick={() => {
                  setIsManualInvite(false);
                  const found = workspaceMembers.find(
                    (m) => m.email.toLowerCase() === selectedWorkspaceMemberEmail.toLowerCase()
                  );
                  if (found) {
                    setInviteName(found.name);
                    setInviteEmail(found.email);
                  }
                }}
                className="text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:underline cursor-pointer"
              >
                ← Back to workspace members list
              </button>
            </div>
          </>
        )}

        <div className="space-y-1">
          <label className="block text-xs font-bold text-slate-700 dark:text-slate-300">Project Role</label>
          <select
            value={inviteRole}
            onChange={(e) => setInviteRole(e.target.value as ProjectMemberRole)}
            className="w-full px-3 py-2 bg-slate-50 dark:bg-[#12151c] border border-slate-200 dark:border-white/[0.08] rounded-xl text-xs font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            {roleOptions.map((r) => (
              <option key={r.name} value={r.value} className="dark:bg-[#12151c]">{r.label}</option>
            ))}
          </select>
          {!isAdminUser && (
            <p className="text-[11px] text-slate-400 dark:text-slate-500 pt-0.5">
              Note: Only workspace administrators can assign Manager or Project Lead roles.
            </p>
          )}
        </div>

        {inviteError && (
          <p className="text-[11px] text-rose-500 font-medium">{inviteError}</p>
        )}
      </form>
    </Modal>
  );
};
