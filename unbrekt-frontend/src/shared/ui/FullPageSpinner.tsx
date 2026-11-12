import React from 'react';
import { Loader2 } from 'lucide-react';
import { siteConfig } from '../../config/site';

/** Full-screen editorial loading spinner used by protected route guards. */
export const FullPageSpinner: React.FC = () => {
  return (
    <div className="min-h-screen bg-[#F3F1EA] flex flex-col items-center justify-center gap-3">
      <Loader2 className="w-8 h-8 text-[#0D0D0C] animate-spin" />
      <p className="font-mono text-xs uppercase tracking-widest text-[#6B675C]">
        Loading {siteConfig.name}...
      </p>
    </div>
  );
};
