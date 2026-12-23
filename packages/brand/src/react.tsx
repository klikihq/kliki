'use client';

import { useEffect, useRef, useState } from 'react';
import { brand, iconSvg, wordmarkSvg } from './brand';

type LogoProps = {
  variant?: 'wordmark' | 'icon';
  /** Light text on dark backgrounds. */
  onDark?: boolean;
  className?: string;
  /** Play the single hotspot pulse when clicked. */
  pulseOnClick?: boolean;
};

/**
 * The logo, drawn inline so it can pulse once on click.
 * The pulse is CSS (`.kk-logo.play`) and stops under prefers-reduced-motion.
 */
export function Logo({
  variant = 'wordmark',
  onDark = false,
  className,
  pulseOnClick = true,
}: LogoProps) {
  const [playing, setPlaying] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const svg =
    variant === 'icon'
      ? iconSvg()
      : wordmarkSvg({
          ink: onDark ? brand.colors.paper : brand.colors.ink,
          accent: brand.colors.accent,
        });

  const play = () => {
    if (!pulseOnClick) return;
    clearTimeout(timer.current);
    setPlaying(false);
    requestAnimationFrame(() => {
      setPlaying(true);
      timer.current = setTimeout(() => setPlaying(false), 600);
    });
  };

  return (
    <span
      className={['kk-logo', playing ? 'play' : '', className ?? ''].join(' ').trim()}
      onClick={play}
      // The SVG carries role="img" and the product name as its label.
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
