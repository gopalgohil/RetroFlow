'use client';

import React from 'react';
import { Check, Minus } from 'lucide-react';

interface PermissionCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange?: () => void;
  label: string;
}

export const PermissionCheckbox: React.FC<PermissionCheckboxProps> = ({
  checked,
  indeterminate = false,
  disabled = false,
  onChange,
  label,
}) => {
  const isOn = checked || indeterminate;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onChange}
      className={`w-5 h-5 rounded-md border flex items-center justify-center transition-all shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#88c958]/40 ${
        isOn
          ? 'bg-[#5cb028] border-[#5cb028] text-white dark:bg-[#88c958] dark:border-[#88c958] dark:text-[#08090a]'
          : 'bg-white dark:bg-[#12151c] border-slate-300 dark:border-white/[0.16] hover:border-[#5cb028] dark:hover:border-[#88c958]'
      } ${disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'}`}
    >
      {indeterminate ? (
        <Minus className="w-3.5 h-3.5" strokeWidth={3} />
      ) : checked ? (
        <Check className="w-3.5 h-3.5" strokeWidth={3} />
      ) : null}
    </button>
  );
};

export default PermissionCheckbox;
