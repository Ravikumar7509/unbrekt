
export type StatusType = 'live' | 'beta' | 'planned';

interface StatusBadgeProps {
  status: StatusType;
  className?: string;
  label?: string;
}

export function StatusBadge({ status, className = '', label }: StatusBadgeProps) {
  const displayLabel = label || status;

  switch (status) {
    case 'live':
      return (
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] sm:text-[11px] font-mono uppercase tracking-wider font-semibold bg-[#DDF2E8] text-[#1F5A3A] border border-[#2E7D4F]/30 ${className}`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#2E7D4F]" />
          <span>{displayLabel}</span>
        </span>
      );

    case 'beta':
      return (
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] sm:text-[11px] font-mono uppercase tracking-wider font-bold bg-[#C8F031] text-[#0D0D0C] ${className}`}
        >
          <span>{displayLabel}</span>
        </span>
      );

    case 'planned':
    default:
      return (
        <span
          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] sm:text-[11px] font-mono uppercase tracking-wider text-[#77746A] border border-dashed border-[#B9B8AE] bg-[#ECE9DF]/40 ${className}`}
        >
          <span>{displayLabel}</span>
        </span>
      );
  }
}
