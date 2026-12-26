import React, { useState } from 'react';

interface BrandLogoProps {
  variant?: 'mark' | 'avatar' | 'light' | 'wordmark';
  size?: number;
  className?: string;
  animate?: boolean;
  tone?: 'auto' | 'light' | 'dark';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  variant = 'mark',
  size = 36,
  className = '',
  animate = false,
  tone = 'auto',
}) => {
  const [failed, setFailed] = useState(false);

  // Use the approved monochrome Deep Navy-on-white mascot mark everywhere to stay strictly on-brand
  const src = '/assets/paper-buddy/logo-light-mark.png';

  const imgBorderClass =
    tone === 'dark'
      ? 'border-white/15'
      : tone === 'light'
        ? 'border-[#080925]/10'
        : 'border-[#080925]/10 dark:border-white/15';

  const textToneClass =
    tone === 'dark'
      ? 'text-[#F5F5FA]'
      : tone === 'light'
        ? 'text-[#080925]'
        : 'text-[#080925] dark:text-white';

  const imgEl = failed ? (
    <div
      style={{ width: size, height: size }}
      className={`flex shrink-0 items-center justify-center rounded-lg font-display font-bold text-xs ${
        tone === 'dark'
          ? 'bg-white text-[#0B0B27]'
          : 'bg-[#080925] text-white dark:bg-white dark:text-[#080925]'
      }`}
      aria-label="Paper Buddy"
    >
      PB
    </div>
  ) : (
    <img
      src={src}
      alt="Paper Buddy logo"
      width={size}
      height={size}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain select-none bg-white border ${imgBorderClass} ${
        variant === 'avatar' ? 'rounded-full p-0.5' : 'rounded-lg p-0.5'
      } ${animate ? 'animate-pb-bob' : ''} ${
        variant === 'mark' || variant === 'avatar' ? className : ''
      }`}
    />
  );

  if (variant === 'wordmark') {
    return (
      <div className={`inline-flex items-center gap-2.5 shrink-0 whitespace-nowrap ${className}`}>
        {imgEl}
        <span className={`font-display font-bold tracking-tight text-[1.06rem] leading-none ${textToneClass}`}>
          Paper Buddy
        </span>
      </div>
    );
  }

  return imgEl;
};
