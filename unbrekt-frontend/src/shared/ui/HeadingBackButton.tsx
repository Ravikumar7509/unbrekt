import { useNavigate } from 'react-router-dom';

interface HeadingBackButtonProps {
  fallback?: string;
  label?: string;
  onClick?: () => void;
  className?: string;
}

/** Clean, consistent text back button with history-first fallback navigation. */
export function HeadingBackButton({
  fallback = '/',
  label = 'Back',
  onClick,
  className = ''
}: HeadingBackButtonProps) {
  const navigate = useNavigate();

  const handlePress = () => {
    if (onClick) {
      onClick();
      return;
    }

    const idx = (window.history.state as { idx?: number } | null)?.idx;
    if (typeof idx === 'number' && idx > 0) {
      navigate(-1);
      return;
    }

    if (
      document.referrer &&
      document.referrer.startsWith(window.location.origin) &&
      window.history.length > 1
    ) {
      navigate(-1);
      return;
    }

    navigate(fallback);
  };

  return (
    <button
      type="button"
      onClick={handlePress}
      aria-label={label}
      className={`inline-flex items-center gap-1.5 text-xs font-semibold text-[#6B675C] hover:text-[#0D0D0C] transition-colors shrink-0 cursor-pointer ${className}`}
    >
      <span aria-hidden="true">←</span>
      <span>{label}</span>
    </button>
  );
}
