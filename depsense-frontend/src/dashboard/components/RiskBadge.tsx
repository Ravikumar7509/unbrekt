import React from 'react';

export type RiskLevel = 'critical' | 'high' | 'medium' | 'low' | 'none' | 'ok';

interface RiskBadgeProps {
  risk: string;
  className?: string;
}

/** Editorial Risk Badge with distinct warning colors matching DepSense design tokens. */
export const RiskBadge: React.FC<RiskBadgeProps> = ({ risk, className = '' }) => {
  const normalized = (risk || 'low').toLowerCase();

  const styles: Record<string, string> = {
    critical: 'bg-[#FDE7E2] text-[#D8341B] border-[#D8341B]/30',
    high: 'bg-[#FFF0E6] text-[#DD5C1B] border-[#DD5C1B]/30',
    medium: 'bg-[#FFF8E1] text-[#A66E00] border-[#A66E00]/30',
    low: 'bg-[#EDF2F7] text-[#4A5568] border-[#CBD5E0]',
    none: 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30',
    ok: 'bg-[#E3EFE7] text-[#1F5A3A] border-[#1F5A3A]/30'
  };

  const badgeStyle = styles[normalized] || styles.low;

  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded font-mono text-[11px] font-bold uppercase tracking-wider border ${badgeStyle} ${className}`}
    >
      {normalized}
    </span>
  );
};
