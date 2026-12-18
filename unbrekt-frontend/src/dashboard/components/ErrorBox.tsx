import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { Button } from '../../shared/ui/Button';

interface ErrorBoxProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}

/** Clean, human-readable error callout with optional retry trigger. */
export const ErrorBox: React.FC<ErrorBoxProps> = ({
  title = 'Something went wrong',
  message,
  onRetry,
  className = ''
}) => {
  return (
    <div
      role="alert"
      className={`rounded-2xl border border-[#D8341B]/25 bg-[#FFF5F3] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${className}`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div className="w-8 h-8 rounded-lg bg-[#FDE7E2] text-[#D8341B] flex items-center justify-center shrink-0">
          <AlertCircle className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <span className="font-sans font-bold text-sm text-[#0D0D0C] block mb-0.5">
            {title}
          </span>
          <p className="text-xs sm:text-sm text-[#6B675C] break-words leading-relaxed">
            {message}
          </p>
        </div>
      </div>

      {onRetry && (
        <Button
          variant="outline"
          onClick={onRetry}
          className="text-xs py-2 px-3.5 self-start sm:self-auto shrink-0 bg-white border-[#DCD8CB] hover:border-[#0D0D0C] text-[#0D0D0C]"
        >
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
          <span>Try Again</span>
        </Button>
      )}
    </div>
  );
};
