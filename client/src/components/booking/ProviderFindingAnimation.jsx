import React from 'react';
import { Clock, MapPin } from 'lucide-react';
import '../../styles/ProviderFinding.css';

const ProviderFindingAnimation = ({
  locality = '',
  city = 'Lucknow',
  heading = 'Finding nearby providers…',
  subtext = "We're looking for an available professional in your area.",
  countdownLabel = '',
}) => {
  const locationLabel = [String(locality || '').trim(), String(city || '').trim()]
    .filter(Boolean)
    .join(', ');

  return (
    <div className="pfind-anim" role="status" aria-live="polite" aria-label={heading}>
      <div className="pfind-radar" aria-hidden="true">
        <span className="pfind-radar__ring pfind-radar__ring--1" />
        <span className="pfind-radar__ring pfind-radar__ring--2" />
        <span className="pfind-radar__ring pfind-radar__ring--3" />
        <span className="pfind-radar__dots">
          <span className="pfind-radar__dot pfind-radar__dot--1" />
          <span className="pfind-radar__dot pfind-radar__dot--2" />
          <span className="pfind-radar__dot pfind-radar__dot--3" />
          <span className="pfind-radar__dot pfind-radar__dot--4" />
        </span>
        <span className="pfind-radar__core">
          <MapPin size={28} strokeWidth={2.1} />
        </span>
      </div>

      <h1 className="pfind-anim__title">{heading}</h1>
      <p className="pfind-anim__subtitle">{subtext}</p>

      <div className="pfind-anim__chips">
        {locationLabel && (
          <span className="pfind-anim__location">
            <MapPin size={14} aria-hidden="true" />
            {locationLabel}
          </span>
        )}
        {countdownLabel && (
          <span className="pfind-anim__timer" aria-label={`Time remaining ${countdownLabel}`}>
            <Clock size={14} aria-hidden="true" />
            <span className="pfind-mono">{countdownLabel}</span>
          </span>
        )}
      </div>
    </div>
  );
};

export default ProviderFindingAnimation;
