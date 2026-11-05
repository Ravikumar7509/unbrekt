import React from 'react';

export function formatTimeAgo(dateString?: string | Date | null): string {
  if (!dateString) return 'Never';
  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 30) return 'Just now';
  if (diffInSeconds < 60) return `${diffInSeconds}s ago`;

  const minutes = Math.floor(diffInSeconds / 60);
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;

  return date.toLocaleDateString();
}

/** Formatted relative time label. */
export const TimeAgo: React.FC<{ date?: string | Date | null; className?: string }> = ({
  date,
  className = ''
}) => {
  return (
    <span className={`font-mono text-xs text-[#6B675C] ${className}`}>
      {formatTimeAgo(date)}
    </span>
  );
};
