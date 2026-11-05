import React from 'react';
import logoImg from '../../assets/unbrekt_app_icon.png';
import { siteConfig } from '../../config/site';

export { logoImg };

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showText?: boolean;
  className?: string;
  imageClassName?: string;
  textClassName?: string;
}

/** Official Unbrekt brand logo component using the neon lime double-curve cyber monogram. */
export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showText = true,
  className = '',
  imageClassName = '',
  textClassName = ''
}) => {
  const sizeMap = {
    sm: { img: 'w-6 h-6 rounded-md', text: 'text-base' },
    md: { img: 'w-7 h-7 rounded-md', text: 'text-lg' },
    lg: { img: 'w-8 h-8 rounded-lg', text: 'text-2xl' }
  };

  const current = sizeMap[size];

  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <img
        src={logoImg}
        alt={`${siteConfig.name} Logo`}
        className={`${current.img} object-cover shadow-2xs group-hover:scale-105 transition-transform shrink-0 ${imageClassName}`}
      />
      {showText && (
        <span
          className={`font-extrabold ${current.text} tracking-tight uppercase font-sans text-[#0D0D0C] ${textClassName}`}
        >
          {siteConfig.name}
        </span>
      )}
    </span>
  );
};
