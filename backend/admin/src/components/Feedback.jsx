import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle } from 'lucide-react';
import Button from './Button';
import { SkeletonAvatar, SkeletonButton, SkeletonText } from './Skeleton';

export const LoadingState = ({ label = 'Loading data…', variant = 'skeleton', rows = 4 }) => {
  if (variant === 'spinner') {
    return (
      <div className="state-block" role="status" aria-live="polite">
        <div className="spinner keep-motion" aria-hidden="true" />
        <p className="state-block__text">{label}</p>
      </div>
    );
  }

  return (
    <div className="sn-skel-state" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, idx) => (
        <div key={idx} className="sn-skel-state__row" aria-hidden="true">
          <SkeletonAvatar loading size={36} radius="10px" />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <SkeletonText loading width={idx % 2 === 0 ? '64%' : '52%'} height={14} />
            <SkeletonText loading width="38%" height={11} />
          </div>
          <SkeletonText loading width={idx % 2 === 0 ? '58%' : '72%'} height={12} />
          <SkeletonButton loading width={72} height={26} />
        </div>
      ))}
    </div>
  );
};

export const EmptyState = ({ icon = null, title, description, action = null }) => (
  <div className="state-block">
    {icon && <div className="state-block__icon" aria-hidden="true">{icon}</div>}
    {title && <h3 className="state-block__title">{title}</h3>}
    {description && <p className="state-block__text">{description}</p>}
    {action && <div className="state-block__action">{action}</div>}
  </div>
);

export const ErrorBanner = ({ message, onRetry = null }) => (
  <div className="error-banner" role="alert">
    <AlertCircle size={18} strokeWidth={1.5} aria-hidden="true" />
    <span className="error-banner__text">{message}</span>
    {onRetry && (
      <Button size="sm" variant="secondary" onClick={onRetry}>
        Retry
      </Button>
    )}
  </div>
);

export const NoticeBanner = ({ message, tone = 'info', onDismiss = null, duration = 2000 }) => {
  const [visible, setVisible] = useState(Boolean(message));
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    if (!message) {
      setVisible(false);
      return undefined;
    }
    setVisible(true);
    const timer = window.setTimeout(() => {
      setVisible(false);
      onDismissRef.current?.();
    }, duration);
    return () => window.clearTimeout(timer);
  }, [message, duration]);

  if (!message || !visible) return null;

  return (
    <div className={`notice-banner notice-banner--${tone}`} role="status" aria-live="polite">
      <span className="notice-banner__text">{message}</span>
    </div>
  );
};
