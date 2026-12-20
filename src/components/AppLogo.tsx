import React from 'react';
import { cn } from '@/lib/utils';

export interface AppLogoProps {
  /** Variant of the logo display */
  variant?: 'icon' | 'full' | 'compact' | 'badge' | 'search-badge';
  /** Preset size of the emblem */
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'splash';
  /** Explicit pixel size override */
  pixelSize?: number;
  /** Whether to show a pulse/halo glow animation */
  animated?: boolean;
  /** Whether to render title typography alongside icon (when variant is full or compact) */
  showText?: boolean;
  /** Optional subtitle or description under the title */
  subtitle?: string;
  /** Custom badge text (defaults to 'LSI') */
  badgeText?: string;
  /** Additional container styling */
  className?: string;
  /** Optional click handler */
  onClick?: () => void;
}

const SIZE_MAP = {
  xs: { box: 18, radius: 4 },
  sm: { box: 24, radius: 6 },
  md: { box: 34, radius: 9 },
  lg: { box: 48, radius: 13 },
  xl: { box: 64, radius: 17 },
  splash: { box: 96, radius: 26 },
};

export const AppLogo: React.FC<AppLogoProps> = ({
  variant = 'icon',
  size = 'md',
  pixelSize,
  animated = false,
  showText = false,
  subtitle,
  badgeText = 'LSI',
  className,
  onClick,
}) => {
  const currentSize = pixelSize || SIZE_MAP[size].box;
  const emblem = (
    <div
      className={cn(
        'relative inline-flex items-center justify-center shrink-0 select-none',
        animated && 'group'
      )}
      style={{ width: currentSize, height: currentSize }}
    >
      {animated && (
        <div
          className="absolute inset-0 rounded-2xl bg-primary/25 blur-xl animate-pulse -z-10 scale-125"
          aria-hidden="true"
        />
      )}
      <img
        src="/icon-512.png"
        width={currentSize}
        height={currentSize}
        alt="Lost Sale Insights — visit log to stock request"
        className="w-full h-full object-contain drop-shadow-sm transition-transform duration-300 group-hover:scale-105"
        decoding="async"
      />
    </div>
  );

  // Micro search-badge variant
  if (variant === 'search-badge') {
    return (
      <div
        className={cn(
          'inline-flex items-center gap-1.5 px-1.5 py-0.5 rounded-md bg-primary/10 border border-primary/20 text-primary select-none shrink-0',
          className
        )}
      >
        {emblem}
        <span className="text-[10px] font-black tracking-wider uppercase opacity-90">LSI</span>
      </div>
    );
  }

  // Icon only
  if (variant === 'icon' && !showText) {
    return emblem;
  }

  // Full / Compact layout with brand typography
  return (
    <div
      onClick={onClick}
      className={cn(
        'inline-flex items-center gap-2.5 sm:gap-3 min-w-0 select-none',
        onClick && 'cursor-pointer',
        className
      )}
    >
      {emblem}

      <div className="flex flex-col min-w-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn(
              'font-extrabold tracking-tight truncate',
              size === 'splash' && 'text-2xl sm:text-3xl text-foreground',
              size === 'xl' && 'text-xl sm:text-2xl text-foreground',
              size === 'lg' && 'text-lg sm:text-xl text-foreground',
              (size === 'md' || size === 'sm' || size === 'xs') && 'text-base sm:text-lg text-foreground'
            )}
          >
            {variant === 'compact' ? (
              <span className="text-gradient-primary font-black">LSI</span>
            ) : (
              <>
                <span className="sm:hidden text-gradient-primary font-black">LSI</span>
                <span className="hidden sm:inline">
                  Lost Sale <span className="text-gradient-primary">Insights</span>
                </span>
              </>
            )}
          </span>

          {badgeText && (
            <span className="hidden md:inline-flex items-center px-1.5 py-0.2 text-[10px] font-black rounded uppercase tracking-wider bg-primary/15 text-primary border border-primary/25 shrink-0">
              {badgeText}
            </span>
          )}
        </div>

        {subtitle && (
          <p
            className={cn(
              'text-muted-foreground truncate font-medium',
              size === 'splash' ? 'text-xs sm:text-sm mt-0.5' : 'text-[11px] sm:text-xs'
            )}
          >
            {subtitle}
          </p>
        )}
      </div>
    </div>
  );
};
