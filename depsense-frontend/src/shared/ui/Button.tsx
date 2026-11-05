import React from 'react';
import { Loader2 } from 'lucide-react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'danger';
  loading?: boolean;
}

/** Editorial styled button with loading state and variant styles. */
export const Button: React.FC<ButtonProps> = ({
  children,
  variant = 'primary',
  loading = false,
  disabled,
  className = '',
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center font-sans font-semibold text-sm rounded-md px-4 py-2.5 transition-all duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none whitespace-nowrap shrink-0';

  const variants = {
    primary: 'bg-[#C8F031] hover:bg-[#B8DD22] text-[#0D0D0C]',
    secondary: 'bg-[#0D0D0C] hover:bg-[#2A2B31] text-[#F3F1EA]',
    outline: 'bg-white hover:bg-[#ECE9DF] text-[#0D0D0C] border border-[#DCD8CB]',
    danger: 'bg-[#D8341B] hover:bg-[#B92A13] text-white border border-[#D8341B]'
  };

  return (
    <button
      disabled={disabled || loading}
      className={`${baseStyles} ${variants[variant]} ${className}`}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
      {children}
    </button>
  );
};
