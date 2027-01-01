import React from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, MapPin, Navigation, Briefcase, Clock, Heart, ChevronRight } from 'lucide-react';
import { SkeletonAvatar, SkeletonIcon, SkeletonText } from '../ui/Skeleton';
import { useSkeleton } from '../../hooks/useSkeleton';

const ProviderCard = ({ provider = null, onToggleSave = null, saving = false, loading }) => {
  const isLoading = useSkeleton(loading);
  if (isLoading) {
    return (
      <article className="pm-provider-card sn-skel-card--loading" aria-hidden="true">
        <div className="pm-provider-card__media">
          <SkeletonAvatar loading size={72} radius="14px" className="pm-provider-card__avatar" />
        </div>
        <div className="pm-provider-card__body">
          <div className="pm-provider-card__name-row">
            <SkeletonText loading width="58%" height={16} />
          </div>
          <div className="pm-provider-card__meta">
            <span className="pm-provider-card__meta-item">
              <SkeletonIcon loading size={14} />
              <SkeletonText loading width="64%" height={12} />
            </span>
            <span className="pm-provider-card__meta-item">
              <SkeletonIcon loading size={14} />
              <SkeletonText loading width="48%" height={12} />
            </span>
            <span className="pm-provider-card__meta-item">
              <SkeletonIcon loading size={14} />
              <SkeletonText loading width="40%" height={12} />
            </span>
          </div>
        </div>
        <span className="pm-provider-card__chevron">
          <SkeletonIcon loading size={18} />
        </span>
      </article>
    );
  }
  if (!provider) return null;
  const fallbackAvatar = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    provider.name || 'P'
  )}&background=f3f4f5&color=0f0f0f&size=160`;
  const locationLabel = [provider.locality, provider.city].filter(Boolean).join(', ') || 'Lucknow';
  const distanceLabel =
    provider.distanceKm != null && Number.isFinite(Number(provider.distanceKm))
      ? `${Number(provider.distanceKm).toFixed(Number(provider.distanceKm) < 10 ? 1 : 0)} km`
      : '';
  const expYears = Number(provider.experienceYears || 0);
  const experienceLabel =
    expYears > 0
      ? `${expYears} ${expYears === 1 ? 'year' : 'years'} experience`
      : 'Experience not listed';
  const isAvailable = Boolean(provider.availableToday);

  return (
    <article className="pm-provider-card">
      <div className="pm-provider-card__media">
        <Link to={`/providers/${provider._id}`} className="pm-provider-card__img-link" aria-label={`View ${provider.name}`}>
          <img
            src={provider.avatar || fallbackAvatar}
            alt={provider.name}
            width="96"
            height="96"
            loading="lazy"
            className="pm-provider-card__avatar"
            onError={(e) => {
              e.currentTarget.src = fallbackAvatar;
            }}
          />
        </Link>
        {onToggleSave && (
          <button
            type="button"
            className="pm-save-btn pm-save-btn--overlay"
            disabled={saving}
            aria-pressed={Boolean(provider.isSaved)}
            aria-label={provider.isSaved ? `Remove ${provider.name} from saved` : `Save ${provider.name}`}
            onClick={() => onToggleSave(provider._id)}
          >
            <Heart
              size={14}
              fill={provider.isSaved ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
          </button>
        )}
      </div>

      <Link to={`/providers/${provider._id}`} className="pm-provider-card__body">
        <div className="pm-provider-card__name-row">
          <h3 className="pm-provider-card__name">{provider.name}</h3>
          {provider.isVerified && (
            <BadgeCheck size={16} className="pm-verified-icon" aria-label="Verified provider" />
          )}
        </div>

        <div className="pm-provider-card__meta">
          <span className="pm-provider-card__meta-item">
            <MapPin size={14} aria-hidden="true" />
            <span className="pm-provider-card__meta-text">
              {locationLabel}
              {distanceLabel && <span className="pm-provider-card__distance-inline"> · {distanceLabel}</span>}
            </span>
          </span>
          {distanceLabel && (
            <span className="pm-provider-card__meta-item pm-provider-card__distance-mobile">
              <Navigation size={14} aria-hidden="true" />
              <span className="pm-provider-card__meta-text">{distanceLabel}</span>
            </span>
          )}

          <span className="pm-provider-card__meta-item">
            <Briefcase size={14} aria-hidden="true" />
            <span className="pm-provider-card__meta-text">{experienceLabel}</span>
          </span>

          <span
            className={`pm-provider-card__meta-item ${
              isAvailable ? 'pm-provider-card__avail--yes' : 'pm-provider-card__avail--no'
            }`}
          >
            <Clock size={14} aria-hidden="true" />
            <span className="pm-provider-card__meta-text">
              {isAvailable ? 'Available today' : 'Unavailable today'}
            </span>
          </span>
        </div>
      </Link>

      <Link
        to={`/providers/${provider._id}`}
        className="pm-provider-card__chevron"
        aria-label={`Open ${provider.name}`}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </Link>
    </article>
  );
};

export default ProviderCard;
