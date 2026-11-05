import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { Button } from '../../shared/ui/Button';

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

/** Clean empty state placeholder with contextual icon and call-to-action button. */
export const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className = ''
}) => {
  return (
    <div
      className={`rounded-xl border border-[#DCD8CB] bg-white p-10 sm:p-14 text-center max-w-xl mx-auto ${className}`}
    >
      <div className="w-12 h-12 rounded-full bg-[#F3F1EA] text-[#1F5A3A] flex items-center justify-center mx-auto mb-4">
        <Icon className="w-6 h-6" />
      </div>
      <h3 className="text-lg font-bold font-sans uppercase tracking-tight text-[#0D0D0C]">
        {title}
      </h3>
      <p className="text-sm text-[#6B675C] mt-1.5 max-w-sm mx-auto leading-relaxed">
        {description}
      </p>

      {actionLabel && onAction && (
        <div className="mt-6">
          <Button variant="primary" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
};
