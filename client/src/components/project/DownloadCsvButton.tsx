'use client';

import React, { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { ProjectApiService } from '@/services/projectApi';
import { notifyError } from '@/lib/notify';

interface DownloadCsvButtonProps {
  /** Project to export. Leave empty to export every project (Admin only). */
  projectId?: string;
  fileName?: string;
  label?: string;
}

export const DownloadCsvButton: React.FC<DownloadCsvButtonProps> = ({
  projectId,
  fileName,
  label = 'Download CSV',
}) => {
  const [busy, setBusy] = useState(false);

  const handleClick = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await ProjectApiService.downloadActionItemsCsv(projectId, fileName);
    } catch (err) {
      notifyError(err, 'Could not download the CSV. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={busy}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-[#0e1015] border border-slate-200 dark:border-white/[0.1] text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-50 dark:hover:bg-white/[0.04] transition-all shadow-xs cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
      <span>{label}</span>
    </button>
  );
};

export default DownloadCsvButton;
