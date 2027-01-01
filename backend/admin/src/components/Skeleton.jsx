import React, { createContext, useContext, useState } from 'react';

const SkeletonContext = createContext(false);

export const useSkeleton = (override) => {
  const ctxLoading = useContext(SkeletonContext);
  return override === undefined ? ctxLoading : Boolean(override);
};

export const SkeletonProvider = ({ loading = false, children }) => (
  <SkeletonContext.Provider value={Boolean(loading)}>
    {children}
  </SkeletonContext.Provider>
);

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

  return (
    <SkeletonProvider loading={isLoading}>
      {React.createElement(
        as,
        {
          className: ['sn-skel-boundary', className].filter(Boolean).join(' '),
          style,
          'aria-busy': isLoading ? 'true' : undefined,
          'aria-label': isLoading ? label : undefined,
          'data-skel-handoff': handoff && !isLoading && transition.revealed ? 'ready' : undefined,
          inert: isLoading ? '' : undefined,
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
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) return children ?? null;

  return React.createElement(as, {
    className: ['sn-skel', className].filter(Boolean).join(' '),
    style: {
      width: toCssSize(width),
      height: toCssSize(height),
      borderRadius: radius !== undefined ? toCssSize(radius) : undefined,
      ...style,
    },
    'aria-hidden': 'true',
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
  if (!isLoading) return children ?? null;

  const lineCount = Math.max(1, Number(lines) || 1);
  if (lineCount === 1) {
    return React.createElement(as, {
      className: ['sn-skel', 'sn-skel--text', className].filter(Boolean).join(' '),
      style: { width: toCssSize(width), height: toCssSize(height), ...style },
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
  if (!isLoading) return children ?? null;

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
  size = 36,
  radius = '50%',
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) return children ?? null;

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

export const SkeletonButton = ({
  width = 76,
  height = 30,
  radius,
  className = '',
  style,
  loading,
  children,
}) => {
  const isLoading = useSkeleton(loading);
  if (!isLoading) return children ?? null;

  return (
    <span
      className={['sn-skel', 'sn-skel--btn', className].filter(Boolean).join(' ')}
      style={{
        width: toCssSize(width),
        height: toCssSize(height),
        borderRadius: radius !== undefined ? toCssSize(radius) : undefined,
        flexShrink: 0,
        ...style,
      }}
      aria-hidden="true"
    />
  );
};

const WIDTH_CYCLE = ['72%', '54%', '82%', '46%', '64%', '58%'];

/**
 * Renders placeholder rows inside a real <tbody> so the actual <table>,
 * columns, headers, widths, and borders stay single-source.
 */
export const SkeletonTableRows = ({ columns = 5, rows = 5 }) => (
  <>
    {Array.from({ length: rows }).map((_, rIdx) => (
      <tr key={`skel-row-${rIdx}`} aria-hidden="true">
        {Array.from({ length: columns }).map((__, cIdx) => {
          const isLast = cIdx === columns - 1;
          const width = isLast ? '56%' : WIDTH_CYCLE[(rIdx + cIdx) % WIDTH_CYCLE.length];
          return (
            <td key={`skel-cell-${rIdx}-${cIdx}`}>
              <SkeletonText
                loading
                width={width}
                height={cIdx === 0 ? 14 : 13}
              />
            </td>
          );
        })}
      </tr>
    ))}
  </>
);

/**
 * Renders a layout-aware strip matching .metric-strip in admin Dashboard/pages.
 */
export const SkeletonMetricStrip = ({ labels = [], count = 4, className = '' }) => {
  const items = labels.length > 0 ? labels : Array.from({ length: count }).map(() => null);
  return (
    <div
      className={['metric-strip', className].filter(Boolean).join(' ')}
      aria-busy="true"
      aria-label="Loading metrics"
    >
      {items.map((label, idx) => (
        <div key={label || idx} className="metric-item">
          <div className="metric-item__label">
            {label || <SkeletonText loading width="62%" height={12} />}
          </div>
          <div className="metric-item__value">
            <SkeletonText loading width="46%" height={26} />
          </div>
          <div className="metric-item__sub">
            <SkeletonText loading width="58%" height={11} />
          </div>
        </div>
      ))}
    </div>
  );
};
