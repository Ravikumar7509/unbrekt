import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { Button } from '../../shared/ui/Button';

interface ErrorBoxProps {
  message: string;
  onRetry?: () => void;
  className?: string;
}

/** Error message container with red background and retry action trigger. */
export const ErrorBox: React.FC<ErrorBoxProps> = ({ message, onRetry, className = '' }) => {
  return (
    <div
      className={`rounded-xl border border-[#D8341B]/30 bg-[#FDE7E2]/60 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs text-[#D8341B] ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold uppercase tracking-wider block mb-0.5 font-mono">
            Error Occurred
          </span>
          <p className="text-sm text-[#0D0D0C]/80">{message}</p>
        </div>
      </div>

      {onRetry && (
        <Button
          variant="outline"
          onClick={onRetry}
          className="text-xs py-1.5 px-3 self-start sm:self-auto shrink-0 bg-white border-[#D8341B]/40 hover:bg-[#FDE7E2] text-[#D8341B]"
        >
          <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
          <span>Retry</span>
        </Button>
      )}
    </div>
  );
};
