import React from 'react';
import { Loader2 } from 'lucide-react';

interface SpinnerProps {
  label?: string;
  className?: string;
}

/** Loading spinner indicator. */
export const Spinner: React.FC<SpinnerProps> = ({ label = 'Loading...', className = '' }) => {
  return (
    <div className={`flex flex-col items-center justify-center p-12 text-[#6B675C] ${className}`}>
      <Loader2 className="w-6 h-6 animate-spin text-[#1F5A3A] mb-2" />
      <span className="font-mono text-xs uppercase tracking-wider">{label}</span>
    </div>
  );
};

/** Skeleton placeholder for data cards and rows. */
export const SkeletonCard: React.FC<{ count?: number }> = ({ count = 3 }) => {
  return (
    <div className="space-y-4">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="rounded-xl border border-[#DCD8CB] bg-white p-6 animate-pulse space-y-3"
        >
          <div className="h-5 bg-[#F3F1EA] rounded w-1/3" />
          <div className="h-4 bg-[#F3F1EA] rounded w-2/3" />
          <div className="h-3 bg-[#F3F1EA] rounded w-1/4 pt-2" />
        </div>
      ))}
    </div>
  );
};
