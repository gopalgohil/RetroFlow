'use client';

import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Loader2,
  Lock,
  ShieldCheck,
  LayoutDashboard,
  FolderKanban,
  CalendarRange,
  MessagesSquare,
  StickyNote,
  ListChecks,
  Users,
  BarChart3,
} from 'lucide-react';
import { PermissionCatalog, Role } from '@/types/role';
import { RoleApiService } from '@/services/roleApi';
import { invalidateAssignableRoles } from '@/hooks/useAssignableRoles';
import { getErrorMessage } from '@/lib/notify';
import { PermissionCheckbox } from './PermissionCheckbox';

const MODULE_ICONS: Record<string, React.ElementType> = {
  dashboard: LayoutDashboard,
  projects: FolderKanban,
  sprints: CalendarRange,
  retros: MessagesSquare,
  cards: StickyNote,
  action_items: ListChecks,
  members: Users,
  analytics: BarChart3,
};

const MATRIX_COLUMNS = ['list', 'view', 'create', 'update', 'delete'];
const ROLE_NAME_RX = /^[a-z][a-z0-9_]{1,39}$/;

const toRoleName = (label: string) =>
  label
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^[0-9_]+/, '')
    .slice(0, 40);

export interface RoleEditorProps {
  catalog: PermissionCatalog;
  role: Role | null; // null = create
  onCancel: () => void;
  onSaved: (role: Role) => void;
}

export const RoleEditor: React.FC<RoleEditorProps> = ({ catalog, role, onCancel, onSaved }) => {
  const isCreate = !role;
  const isLocked = role?.type === 'super_admin';

  const [label, setLabel] = useState(role?.label || '');
  const [name, setName] = useState(role?.name || '');
  const [nameTouched, setNameTouched] = useState(Boolean(role));
  const [description, setDescription] = useState(role?.description || '');
  const [selected, setSelected] = useState<Set<string>>(new Set(role?.permissions || []));
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const totalKeys = useMemo(
    () => catalog.modules.reduce((n, m) => n + m.actions.length + m.extras.length, 0),
    [catalog]
  );

  const moduleKeys = (moduleKey: string) => {
    const m = catalog.modules.find((x) => x.key === moduleKey);
    return m ? [...m.actions, ...m.extras].map((a) => `${moduleKey}.${a}`) : [];
  };

  const toggle = (key: string) => {
    if (isLocked) return;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleModuleAll = (moduleKey: string) => {
    if (isLocked) return;
    const keys = moduleKeys(moduleKey);
    const allOn = keys.every((k) => selected.has(k));
    setSelected((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => (allOn ? next.delete(k) : next.add(k)));
      return next;
    });
  };

  const toggleExpanded = (moduleKey: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(moduleKey)) next.delete(moduleKey);
      else next.add(moduleKey);
      return next;
    });

  const handleLabelChange = (value: string) => {
    setLabel(value);
    if (isCreate && !nameTouched) setName(toRoleName(value));
  };

  const handleSave = async () => {
    setError(null);
    const cleanLabel = label.trim();
    const cleanName = name.trim();

    if (isCreate && !ROLE_NAME_RX.test(cleanName)) {
      setError('Role name must be 2-40 lowercase letters, numbers or underscores (e.g. qa_engineer).');
      return;
    }
    if (cleanLabel.length < 2 || cleanLabel.length > 50) {
      setError('Role label must be between 2 and 50 characters.');
      return;
    }

    setIsSaving(true);
    try {
      const permissions = Array.from(selected);
      const saved = isCreate
        ? await RoleApiService.createRole({ name: cleanName, label: cleanLabel, description: description.trim(), permissions })
        : await RoleApiService.updateRole(role!._id, { label: cleanLabel, description: description.trim(), permissions });
      invalidateAssignableRoles();
      onSaved(saved);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to save role. Please try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  const title = isCreate ? 'Create Role' : isLocked ? role!.label : 'Edit Role';
  const inputClass =
    'w-full px-3.5 py-2.5 bg-slate-50 dark:bg-[#12151c] border border-slate-200 dark:border-white/[0.08] rounded-xl text-sm text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-[#88c958]/20 focus:border-[#88c958] transition-all disabled:opacity-70 disabled:cursor-not-allowed';

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header + breadcrumb */}
      <div className="flex flex-col gap-3 border-b border-slate-200 dark:border-white/[0.08] pb-4">
        <nav className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 dark:text-slate-500" aria-label="Breadcrumb">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1 hover:text-[#5cb028] dark:hover:text-[#88c958] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Roles & Permissions
          </button>
          <ChevronRight className="w-3 h-3" />
          <span className="text-slate-600 dark:text-slate-300">{isCreate ? 'Create Role' : role!.label}</span>
        </nav>
        <h2 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-[#5cb028] dark:text-[#88c958]" />
          {title}
        </h2>
      </div>

      {isLocked && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 text-xs font-semibold">
          <Lock className="w-4 h-4 shrink-0 mt-px" />
          The Workspace Admin role always has every permission. It is locked and cannot be edited.
        </div>
      )}

      {/* Role details */}
      <div className="rounded-2xl bg-white dark:bg-[#0e1015] border border-slate-200 dark:border-white/[0.08] shadow-xs p-5 sm:p-6 space-y-4">
        <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">Role Details</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="role-label" className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Role Label <span className="text-rose-500">*</span>
            </label>
            <input
              id="role-label"
              type="text"
              value={label}
              maxLength={50}
              disabled={isLocked}
              onChange={(e) => handleLabelChange(e.target.value)}
              placeholder="e.g. QA Engineer"
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="role-name" className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Role Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="role-name"
              type="text"
              value={name}
              maxLength={40}
              disabled={!isCreate}
              onChange={(e) => {
                setNameTouched(true);
                setName(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''));
              }}
              placeholder="e.g. qa_engineer"
              className={`${inputClass} font-mono`}
            />
            <p className="text-[11px] text-slate-400 dark:text-slate-500">
              {isCreate ? 'Unique ID. Lowercase letters, numbers and underscores.' : 'Role name cannot be changed.'}
            </p>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="role-type" className="text-xs font-bold text-slate-700 dark:text-slate-200">
              Role Type
            </label>
            <select id="role-type" disabled className={inputClass} value={role?.type || 'custom'}>
              <option value="custom">Custom Role</option>
              <option value="system">System Role</option>
              <option value="super_admin">Super Admin</option>
            </select>
          </div>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="role-desc" className="text-xs font-bold text-slate-700 dark:text-slate-200">
            Description
          </label>
          <input
            id="role-desc"
            type="text"
            value={description}
            maxLength={200}
            disabled={isLocked}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What can this role do? (optional)"
            className={inputClass}
          />
        </div>
      </div>

      {/* Permissions matrix */}
      <div className="rounded-2xl bg-white dark:bg-[#0e1015] border border-slate-200 dark:border-white/[0.08] shadow-xs overflow-hidden">
        <div className="p-5 sm:p-6 border-b border-slate-100 dark:border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Module Permissions Matrix
          </h3>
          <span className="self-start sm:self-auto px-2.5 py-1 rounded-full bg-[#5cb028]/10 dark:bg-[#88c958]/15 text-[#3d8318] dark:text-[#88c958] text-[11px] font-bold">
            {selected.size} of {totalKeys} selected
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-600 dark:text-slate-300 min-w-[720px]">
            <thead className="bg-slate-50/80 dark:bg-[#12151c]/70 text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200/60 dark:border-white/[0.08]">
              <tr>
                <th className="px-6 py-3.5">Menu / Module</th>
                {MATRIX_COLUMNS.map((a) => (
                  <th key={a} className="px-3 py-3.5 text-center">
                    {catalog.actionLabels[a] || a}
                  </th>
                ))}
                <th className="px-3 py-3.5 text-center">All</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/[0.05]">
              {catalog.modules.map((m) => {
                const Icon = MODULE_ICONS[m.key] || ShieldCheck;
                const keys = moduleKeys(m.key);
                const onCount = keys.filter((k) => selected.has(k)).length;
                const extrasOn = m.extras.filter((a) => selected.has(`${m.key}.${a}`)).length;
                const isOpen = expanded.has(m.key);
                return (
                  <React.Fragment key={m.key}>
                    <tr className="hover:bg-slate-50/50 dark:hover:bg-white/[0.03] transition-colors">
                      <td className="px-6 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <Icon className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" />
                          <span className="font-bold text-slate-900 dark:text-white">{m.label}</span>
                          {m.extras.length > 0 && (
                            <button
                              type="button"
                              onClick={() => toggleExpanded(m.key)}
                              aria-expanded={isOpen}
                              className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-lg border border-slate-200 dark:border-white/[0.08] text-[10px] font-bold text-slate-500 dark:text-slate-400 hover:border-[#5cb028] hover:text-[#5cb028] dark:hover:border-[#88c958] dark:hover:text-[#88c958] transition-colors cursor-pointer"
                              title="Show special actions"
                            >
                              More {extrasOn > 0 ? `(${extrasOn}/${m.extras.length})` : `(${m.extras.length})`}
                              <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                            </button>
                          )}
                        </div>
                      </td>
                      {MATRIX_COLUMNS.map((a) => (
                        <td key={a} className="px-3 py-3.5">
                          <div className="flex justify-center">
                            {m.actions.includes(a) ? (
                              <PermissionCheckbox
                                checked={selected.has(`${m.key}.${a}`)}
                                disabled={isLocked}
                                onChange={() => toggle(`${m.key}.${a}`)}
                                label={`${m.label}: ${catalog.actionLabels[a] || a}`}
                              />
                            ) : (
                              <span className="text-slate-300 dark:text-slate-600" aria-label="Not applicable">—</span>
                            )}
                          </div>
                        </td>
                      ))}
                      <td className="px-3 py-3.5">
                        <div className="flex justify-center">
                          <PermissionCheckbox
                            checked={onCount === keys.length && keys.length > 0}
                            indeterminate={onCount > 0 && onCount < keys.length}
                            disabled={isLocked}
                            onChange={() => toggleModuleAll(m.key)}
                            label={`${m.label}: All`}
                          />
                        </div>
                      </td>
                    </tr>
                    {isOpen && m.extras.length > 0 && (
                      <tr className="bg-slate-50/60 dark:bg-white/[0.02]">
                        <td colSpan={MATRIX_COLUMNS.length + 2} className="px-6 py-3">
                          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 pl-6.5">
                            <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                              Special actions
                            </span>
                            {m.extras.map((a) => (
                              <label key={a} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                                <PermissionCheckbox
                                  checked={selected.has(`${m.key}.${a}`)}
                                  disabled={isLocked}
                                  onChange={() => toggle(`${m.key}.${a}`)}
                                  label={`${m.label}: ${catalog.actionLabels[a] || a}`}
                                />
                                {catalog.actionLabels[a] || a}
                              </label>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        {error && (
          <div className="mx-5 sm:mx-6 mt-4 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 text-xs font-semibold">
            {error}
          </div>
        )}

        <div className="p-5 sm:p-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSaving}
            className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/[0.08] bg-white dark:bg-[#12151c] text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
          >
            {isLocked ? 'Back' : 'Cancel'}
          </button>
          {!isLocked && (
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#5cb028] hover:bg-[#4e9921] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer disabled:opacity-60 dark:bg-[#88c958] dark:hover:bg-[#76b349] dark:text-[#08090a]"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              {isCreate ? 'Create Role' : 'Save Changes'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default RoleEditor;
