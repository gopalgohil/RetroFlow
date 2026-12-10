'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { History, Loader2 } from 'lucide-react';
import { AuditLogEntry, RoleApiService } from '@/services/roleApi';
import { getErrorMessage } from '@/lib/notify';

const ACTION_LABEL: Record<string, string> = {
  'role.create': 'Role created',
  'role.update': 'Role updated',
  'role.delete': 'Role deleted',
  'member.role_change': 'Member role',
  'member.remove': 'Member removed',
  'project_member.role_change': 'Project role',
  'project_member.add': 'Project member added',
  'project_member.remove': 'Project member removed',
  'project_member.invite': 'Project invite',
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export const AuditLogPanel: React.FC = () => {
  const [items, setItems] = useState<AuditLogEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (p: number) => {
    setLoading(true);
    try {
      const data = await RoleApiService.getAuditLog(p);
      setItems(data.items);
      setTotal(data.total);
      setPageSize(data.pageSize);
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to load audit log.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(page);
  }, [load, page]);

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-white/[0.08] overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-slate-200 dark:border-white/[0.08]">
        <History className="w-4 h-4 text-slate-500" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Audit log</h3>
        <span className="text-xs text-slate-500">Who changed roles and permissions</span>
        {loading && <Loader2 className="w-4 h-4 animate-spin ml-auto text-slate-400" />}
      </div>
      {error ? (
        <p className="p-4 text-xs text-red-600">{error}</p>
      ) : items.length === 0 && !loading ? (
        <p className="p-4 text-xs text-slate-500">No changes recorded yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-white/[0.06]">
          {items.map((e) => (
            <li key={e._id} className="px-4 py-3 text-xs flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-4">
              <span className="font-bold text-slate-700 dark:text-slate-200 sm:w-28 shrink-0">
                {ACTION_LABEL[e.action] || e.action}
              </span>
              <span className="flex-1 text-slate-600 dark:text-slate-300">{e.summary}</span>
              <span className="text-slate-500 sm:text-right">
                by {e.actorName || e.actorEmail} · {fmt(e.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between px-4 py-2 border-t border-slate-200 dark:border-white/[0.08] text-xs">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="font-bold disabled:opacity-40 cursor-pointer">
            Newer
          </button>
          <span className="text-slate-500">Page {page} of {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="font-bold disabled:opacity-40 cursor-pointer">
            Older
          </button>
        </div>
      )}
    </div>
  );
};

export default AuditLogPanel;
