import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  labelAction?: React.ReactNode;
  error?: string;
  hint?: string;
  rightElement?: React.ReactNode;
}

/** Form input field styled with hairline borders, optional label, labelAction, right element, and validation error. */
export const Input: React.FC<InputProps> = ({
  label,
  labelAction,
  error,
  hint,
  rightElement,
  id,
  className = '',
  ...props
}) => {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, '-') : undefined);

  return (
    <div className="w-full space-y-1.5 text-left">
      {(label || labelAction) && (
        <div className="flex items-center justify-between">
          {label && (
            <label
              htmlFor={inputId}
              className="block text-xs font-mono uppercase tracking-wider text-[#6B675C]"
            >
              {label}
            </label>
          )}
          {labelAction}
        </div>
      )}

      <div className="relative">
        <input
          id={inputId}
          className={`w-full px-3.5 py-2.5 rounded-md bg-white border text-sm text-[#0D0D0C] placeholder-[#9A978B] transition-colors focus:outline-none ${
            rightElement ? 'pr-11' : ''
          } ${
            error
              ? 'border-[#D8341B] focus:border-[#D8341B] bg-[#FDE7E2]/20'
              : 'border-[#DCD8CB] focus:border-[#1F5A3A]'
          } ${className}`}
          {...props}
        />
        {rightElement && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center text-[#6B675C]">
            {rightElement}
          </div>
        )}
      </div>

      {hint && !error && (
        <p className="text-[12px] text-[#6B675C] font-mono">{hint}</p>
      )}

      {error && (
        <p className="text-[12px] text-[#D8341B] font-medium">{error}</p>
      )}
    </div>
  );
};
