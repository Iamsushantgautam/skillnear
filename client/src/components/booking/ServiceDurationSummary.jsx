import React, { useEffect, useState } from 'react';
import { Calendar, Clock } from 'lucide-react';
import {
  formatDateTime,
  formatHoursMinutes,
  getServiceTimingState,
} from '../../utils/bookingTime';
import '../../styles/BookedServiceSystem.css';

const ServiceDurationSummary = ({ booking }) => {
  const dur = booking?.duration || {};
  const estMin =
    Number.isFinite(Number(dur.estimatedMinutes)) && Number(dur.estimatedMinutes) > 0
      ? Number(dur.estimatedMinutes)
      : booking?.bookingMode === 'HOURLY_PROVIDER' && Number(booking?.durationMinutes) > 0
      ? Number(booking.durationMinutes)
      : null;

  const initialTiming = getServiceTimingState(booking);
  const isOngoing = initialTiming.state === 'in_progress';
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isOngoing) return undefined;
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [isOngoing]);

  const timing = isOngoing ? getServiceTimingState(booking, nowMs) : initialTiming;
  const paymentStatus = String(
    booking?.paymentSummary?.status || booking?.paymentStatus || ''
  ).toLowerCase();
  const isPaidOrRefunded = paymentStatus === 'paid' || paymentStatus === 'refunded';

  return (
    <dl className="bs-detail-list">
      {estMin && (
        <div className="bs-detail-row">
          <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={13} aria-hidden="true" /> Estimated duration
          </dt>
          <dd>{formatHoursMinutes(estMin)}</dd>
        </div>
      )}

      {timing.state === 'not_started' && (
        <div className="bs-detail-row">
          <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={13} aria-hidden="true" /> Actual service
          </dt>
          <dd>Not started</dd>
        </div>
      )}

      {timing.startedAt && (
        <div className="bs-detail-row">
          <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={13} aria-hidden="true" /> Service started
          </dt>
          <dd>{formatDateTime(timing.startedAt)}</dd>
        </div>
      )}

      {timing.completedAt && (
        <div className="bs-detail-row">
          <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={13} aria-hidden="true" />{' '}
            {isPaidOrRefunded ? 'Service completed' : 'Service finished'}
          </dt>
          <dd>{formatDateTime(timing.completedAt)}</dd>
        </div>
      )}

      {timing.state === 'in_progress' && timing.durationLabel && (
        <div className="bs-detail-row">
          <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={13} aria-hidden="true" /> Elapsed duration
          </dt>
          <dd className="bs-strong">{timing.durationLabel}</dd>
        </div>
      )}

      {timing.state === 'completed' && timing.durationLabel && (
        <div className="bs-detail-row">
          <dt style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Clock size={13} aria-hidden="true" /> Total duration
          </dt>
          <dd className="bs-strong">{timing.durationLabel}</dd>
        </div>
      )}
    </dl>
  );
};

export default ServiceDurationSummary;
