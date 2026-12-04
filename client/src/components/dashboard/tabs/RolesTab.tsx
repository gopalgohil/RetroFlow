'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, Lock, Pencil, Plus, RefreshCw, ShieldCheck, Trash2, X } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui';
import { PermissionCatalog, Role, RoleType } from '@/types/role';
import { RoleApiService } from '@/services/roleApi';
import { invalidateAssignableRoles } from '@/hooks/useAssignableRoles';
import { getErrorMessage, notifyError } from '@/lib/notify';
import { RoleEditor } from './roles/RoleEditor';

const TYPE_BADGE: Record<RoleType, { label: string; className: string }> = {
  super_admin: {
    label: 'Super Admin',
    className:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
  },
  system: {
    label: 'System',
    className:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
  },
  custom: {
    label: 'Custom',
    className: 'bg-sky-50 dark:bg-sky-950/40 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800/60',
  },
};

type View = { mode: 'list' } | { mode: 'create' } | { mode: 'edit'; role: Role };

interface RolesTabProps {
  /** Changes when "Roles & Permissions" is clicked in the sidebar while already open. */
  resetSignal?: number;
}

export const RolesTab: React.FC<RolesTabProps> = ({ resetSignal = 0 }) => {
  const [catalog, setCatalog] = useState<PermissionCatalog | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [view, setView] = useState<View>({ mode: 'list' });

  // Clicking the sidebar item again closes the editor and shows the roles list.
  const [lastResetSignal, setLastResetSignal] = useState(resetSignal);
  if (resetSignal !== lastResetSignal) {
    setLastResetSignal(resetSignal);
    setView({ mode: 'list' });
  }
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchRoles = useCallback(async () => {
    try {
      const [cat, list] = await Promise.all([RoleApiService.getCatalog(), RoleApiService.listRoles()]);
      setCatalog(cat);
      setRoles(list);
    } catch (err) {
      setLoadError(getErrorMessage(err, 'Failed to load roles.'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchRoles();
  }, [fetchRoles]);

  const load = () => {
    setIsLoading(true);
    setLoadError(null);
    fetchRoles();
  };

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 3500);
  };

  const handleSaved = (saved: Role, wasCreate: boolean) => {
    setRoles((prev) => (wasCreate ? [...prev, saved] : prev.map((r) => (r._id === saved._id ? saved : r))));
    setView({ mode: 'list' });
    showNotice(`Role "${saved.label}" ${wasCreate ? 'created' : 'updated'}.`);
  };

  const handleConfirmDelete = async () => {
    if (!roleToDelete) return;
    setIsDeleting(true);
    try {
      await RoleApiService.deleteRole(roleToDelete._id);
      invalidateAssignableRoles();
      setRoles((prev) => prev.filter((r) => r._id !== roleToDelete._id));
      showNotice(`Role "${roleToDelete.label}" deleted.`);
    } catch (err) {
      notifyError(err, 'Failed to delete role.');
    } finally {
      setIsDeleting(false);
      setRoleToDelete(null);
    }
  };

  if (catalog && view.mode !== 'list') {
    const editingRole = view.mode === 'edit' ? view.role : null;
    return (
      <RoleEditor
        key={editingRole?._id || 'new'}
        catalog={catalog}
        role={editingRole}
        onCancel={() => setView({ mode: 'list' })}
        onSaved={(saved) => handleSaved(saved, view.mode === 'create')}
      />
    );
  }

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-white/[0.08] pb-4">
        <div>
          <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#5cb028] dark:text-[#88c958]" />
            Roles & Permissions
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage roles and their module permissions. Click the pencil to edit a role.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setView({ mode: 'create' })}
          disabled={!catalog}
          className="self-start sm:self-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#5cb028] hover:bg-[#4e9921] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-50 dark:bg-[#88c958] dark:hover:bg-[#76b349] dark:text-[#08090a]"
        >
          <Plus className="w-4 h-4" />
          New Role
        </button>
      </div>


      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold flex items-center justify-between animate-in fade-in">
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            {notice}
          </span>
          <button type="button" onClick={() => setNotice(null)} className="cursor-pointer" aria-label="Dismiss">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="rounded-2xl bg-white dark:bg-[#0e1015] border border-slate-200 dark:border-white/[0.08] shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300 min-w-[640px]">
            <thead className="bg-slate-50/80 dark:bg-[#12151c]/70 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200/60 dark:border-white/[0.08]">
              <tr>
                <th className="px-6 py-3.5">Label</th>
                <th className="px-6 py-3.5">Name</th>
                <th className="px-6 py-3.5">Type</th>
                <th className="px-6 py-3.5">Permissions</th>
                <th className="px-6 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-6 py-4"><div className="h-3.5 w-32 bg-slate-200/80 dark:bg-white/[0.06] rounded-md" /></td>
                    <td className="px-6 py-4"><div className="h-3.5 w-24 bg-slate-100 dark:bg-white/[0.06] rounded-md" /></td>
                    <td className="px-6 py-4"><div className="h-5 w-16 bg-slate-100 dark:bg-white/[0.06] rounded-full" /></td>
                    <td className="px-6 py-4"><div className="h-3.5 w-24 bg-slate-100 dark:bg-white/[0.06] rounded-md" /></td>
                    <td className="px-6 py-4"><div className="h-7 w-16 bg-slate-100 dark:bg-white/[0.06] rounded-xl ml-auto" /></td>
                  </tr>
                ))
              ) : loadError ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center">
                    <p className="text-xs text-rose-600 dark:text-rose-400 font-semibold mb-3">{loadError}</p>
                    <button
                      type="button"
                      onClick={load}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-white/[0.08] text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-white/[0.05] cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Retry
                    </button>
                  </td>
                </tr>
              ) : roles.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 dark:text-slate-500 text-xs">
                    No roles found.
                  </td>
                </tr>
              ) : (
                roles.map((r) => {
                  const badge = TYPE_BADGE[r.type] || TYPE_BADGE.custom;
                  const isLocked = r.type === 'super_admin';
                  return (
                    <tr key={r._id} className="hover:bg-slate-50/50 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="px-6 py-4">
                        <p className="font-bold text-slate-900 dark:text-white">{r.label}</p>
                        {r.description && (
                          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-0.5 max-w-xs truncate" title={r.description}>
                            {r.description}
                          </p>
                        )}
                      </td>
                      <td className="px-6 py-4 font-mono text-slate-500 dark:text-slate-400">{r.name}</td>
                      <td className="px-6 py-4">
                        <span className={`inline-flex px-2.5 py-0.5 rounded-full border text-[10px] font-bold uppercase tracking-wide ${badge.className}`}>
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-6 py-4 font-semibold text-slate-700 dark:text-slate-200">
                        {r.permissions.length} permission{r.permissions.length !== 1 ? 's' : ''}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setView({ mode: 'edit', role: r })}
                            className="p-1.5 rounded-xl border border-slate-200/90 dark:border-white/[0.08] hover:border-[#5cb028] dark:hover:border-[#88c958] bg-white dark:bg-[#12151c] text-slate-500 hover:text-[#5cb028] dark:text-slate-400 dark:hover:text-[#88c958] transition-all cursor-pointer shadow-2xs"
                            title={isLocked ? 'View locked role' : `Edit ${r.label}`}
                            aria-label={isLocked ? `View ${r.label}` : `Edit ${r.label}`}
                          >
                            {isLocked ? <Lock className="w-4 h-4" /> : <Pencil className="w-4 h-4" />}
                          </button>
                          {r.type === 'custom' && (
                            <button
                              type="button"
                              onClick={() => setRoleToDelete(r)}
                              className="p-1.5 rounded-xl border border-slate-200/90 dark:border-white/[0.08] hover:border-rose-300 dark:hover:border-rose-500/50 bg-white dark:bg-[#12151c] text-slate-500 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition-all cursor-pointer shadow-2xs"
                              title={`Delete ${r.label}`}
                              aria-label={`Delete ${r.label}`}
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {isLoading && (
          <div className="sr-only" role="status">
            <Loader2 /> Loading roles
          </div>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(roleToDelete)}
        onClose={() => !isDeleting && setRoleToDelete(null)}
        onConfirm={handleConfirmDelete}
        title="Delete role?"
        message={`"${roleToDelete?.label || ''}" will be permanently deleted. This cannot be undone.`}
        confirmLabel="Delete Role"
        variant="danger"
        isLoading={isDeleting}
      />
    </div>
  );
};

export default RolesTab;
