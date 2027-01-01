import React from 'react';
import { AlertCircle } from 'lucide-react';
import Button from './Button';

const ErrorState = ({
  title = 'Something went wrong',
  message = 'Please try again in a moment.',
  onRetry,
  retryLabel = 'Try again',
}) => (
  <div className="sn-state-box sn-state-box--error" role="alert">
    <div className="sn-state-icon sn-state-icon--error" aria-hidden="true">
      <AlertCircle size={24} />
    </div>
    <h3 className="sn-state-title">{title}</h3>
    <p className="sn-state-desc">{message}</p>
    {onRetry && (
      <div className="sn-state-action">
        <Button variant="outline" onClick={onRetry}>
          {retryLabel}
        </Button>
      </div>
    )}
  </div>
);

export default ErrorState;
