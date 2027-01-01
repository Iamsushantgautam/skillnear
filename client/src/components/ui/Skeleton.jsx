import React, { useState } from 'react';
import { SkeletonContext, useSkeleton } from '../../hooks/useSkeleton';
import { getSkeletonAriaProps } from '../../utils/skeletonState';

/**
 * Provides loading mode to any skeleton-aware component inside its subtree.
 * When loading is true, compatible components render neutral placeholders
 * using their exact real layout, dimensions, and responsive CSS.
 */
export const SkeletonProvider = ({ loading = false, children }) => (
  <SkeletonContext.Provider value={Boolean(loading)}>
    {children}
  </SkeletonContext.Provider>
);

/**
 * Async region boundary that:
 * - exposes aria-busy only while loading
 * - sets inert on loading placeholders so controls cannot be focused/clicked
 * - performs a subtle Skeleton Handoff opacity fade when transitioning loading -> ready
 * - never delays already-ready content on initial mount
 */
export const LoadingBoundary = ({
  loading = false,
  label = 'Loading',
  as = 'div',
  className = '',
  style,
  handoff = true,
  children,
  ...rest
}) => {
  const isLoading = Boolean(loading);
  const [transition, setTransition] = useState({
    prevLoading: isLoading,
    revealed: false,
  });

  if (transition.prevLoading !== isLoading) {
    setTransition({
      prevLoading: isLoading,
      revealed: transition.prevLoading && !isLoading,
    });
  }

  const ariaProps = getSkeletonAriaProps(isLoading, label);
  const handoffAttr = handoff && !isLoading && transition.revealed ? 'ready' : undefined;
  const classes = ['sn-skel-boundary', className].filter(Boolean).join(' ');

  return (
    <SkeletonProvider loading={isLoading}>
      {React.createElement(
        as,
        {
          className: classes,
          style,
          'data-skel-handoff': handoffAttr,
          inert: isLoading ? '' : undefined,
          ...ariaProps,
          ...rest,
        },
        children
      )}
    </SkeletonProvider>
  );
};

const toCssSize = (val) => {
  if (val === undefined || val === null || val === '') return undefined;
  return typeof val === 'number' ? `${val}px` : val;
};

export const SkeletonBlock = ({
  as = 'span',
  width,
  height,
  radius,
  aspectRatio,
  className = '',
  style,
  loading,
  children,
  ...rest
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) {
    return children ?? null;
  }

  const mergedStyle = {
    ...(width !== undefined ? { width: toCssSize(width) } : null),
    ...(height !== undefined ? { height: toCssSize(height) } : null),
    ...(radius !== undefined ? { borderRadius: toCssSize(radius) } : null),
    ...(aspectRatio ? { aspectRatio } : null),
    ...style,
  };

  return React.createElement(as, {
    className: ['sn-skel', className].filter(Boolean).join(' '),
    style: mergedStyle,
    'aria-hidden': 'true',
    ...rest,
  });
};

export const SkeletonText = ({
  as = 'span',
  width = '100%',
  lastLineWidth = '68%',
  height = '0.9em',
  lines = 1,
  gap = 6,
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) {
    return children ?? null;
  }

  const lineCount = Math.max(1, Number(lines) || 1);
  if (lineCount === 1) {
    return React.createElement(as, {
      className: ['sn-skel', 'sn-skel--text', className].filter(Boolean).join(' '),
      style: {
        width: toCssSize(width),
        height: toCssSize(height),
        ...style,
      },
      'aria-hidden': 'true',
    });
  }

  return (
    <span
      className={['sn-skel-lines', className].filter(Boolean).join(' ')}
      style={{ gap: toCssSize(gap), width: toCssSize(width), ...style }}
      aria-hidden="true"
    >
      {Array.from({ length: lineCount }).map((_, idx) => (
        <span
          key={idx}
          className="sn-skel sn-skel--text"
          style={{
            width: idx === lineCount - 1 ? toCssSize(lastLineWidth) : '100%',
            height: toCssSize(height),
          }}
        />
      ))}
    </span>
  );
};

export const SkeletonMedia = ({
  width = '100%',
  height,
  aspectRatio,
  radius,
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) {
    return children ?? null;
  }

  return (
    <span
      className={['sn-skel', 'sn-skel--media', className].filter(Boolean).join(' ')}
      style={{
        width: toCssSize(width),
        height: toCssSize(height),
        aspectRatio,
        borderRadius: radius !== undefined ? toCssSize(radius) : undefined,
        ...style,
      }}
      aria-hidden="true"
    />
  );
};

export const SkeletonAvatar = ({
  size = 40,
  radius = '50%',
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) {
    return children ?? null;
  }

  return (
    <span
      className={['sn-skel', radius === '50%' ? 'sn-skel--circle' : '', className]
        .filter(Boolean)
        .join(' ')}
      style={{
        width: toCssSize(size),
        height: toCssSize(size),
        borderRadius: toCssSize(radius),
        flexShrink: 0,
        ...style,
      }}
      aria-hidden="true"
    />
  );
};

export const SkeletonIcon = ({
  size = 16,
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) {
    return children ?? null;
  }

  return (
    <span
      className={['sn-skel', 'sn-skel--icon', className].filter(Boolean).join(' ')}
      style={{
        width: toCssSize(size),
        height: toCssSize(size),
        ...style,
      }}
      aria-hidden="true"
    />
  );
};

export const SkeletonButton = ({
  width = 72,
  height = 34,
  radius = 'var(--radius-pill)',
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) {
    return children ?? null;
  }

  return (
    <span
      className={['sn-skel', 'sn-skel--btn', className].filter(Boolean).join(' ')}
      style={{
        width: toCssSize(width),
        height: toCssSize(height),
        borderRadius: toCssSize(radius),
        flexShrink: 0,
        ...style,
      }}
      aria-hidden="true"
    />
  );
};
