import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  Star,
  Briefcase,
  Calendar,
  MessageSquare,
  CheckCircle,
  Share2,
  Shield,
  Award,
  MapPin,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../utils/api';
import ServiceList from '../../components/services/ServiceList';
import ServiceCard from '../../components/services/ServiceCard';
import EmptyState from '../../components/ui/EmptyState';
import ErrorState from '../../components/ui/ErrorState';
import Button from '../../components/ui/Button';
import { LoadingBoundary, SkeletonAvatar, SkeletonText } from '../../components/ui/Skeleton';
import '../../styles/ProductPages.css';

const PublicProfile = () => {
  const { username } = useParams();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notFound, setNotFound] = useState(false);

  const loadProfile = useCallback(
    async (signal) => {
      setLoading(true);
      setError('');
      setNotFound(false);
      try {
        const { data } = await api.get(`/api/users/public/${encodeURIComponent(username)}`, {
          signal,
        });
        if (!signal?.aborted) {
          setProfile(data);
        }
      } catch (err) {
        if (signal?.aborted || err.code === 'ERR_CANCELED') return;
        if (err.response?.status === 404) {
          setNotFound(true);
        } else {
          setError(err.response?.data?.message || 'Could not load this profile.');
        }
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [username]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadProfile(controller.signal);
    return () => controller.abort();
  }, [loadProfile]);

  const handleShare = async () => {
    const url = window.location.href;
    const title = profile?.user?.name ? `${profile.user.name} on SkillNear` : 'SkillNear Profile';
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        toast.success('Profile link copied');
      } else {
        toast.error('Copy link is not supported in this browser.');
      }
    } catch {
      /* user cancelled share */
    }
  };

  if (loading) {
    return (
      <LoadingBoundary loading label="Loading profile" className="container pp-page">
        <div className="prof-header">
          <SkeletonAvatar loading size={96} radius="10px" />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <SkeletonText loading width="40%" height={26} />
            <SkeletonText loading width="25%" height={14} />
            <SkeletonText loading width="76%" height={14} />
          </div>
        </div>
        <div style={{ marginBottom: 20 }}>
          <SkeletonText loading width={180} height={22} />
        </div>
        <div className="sf-grid">
          {[1, 2, 3].map((i) => (
            <ServiceCard key={i} variant="grid" loading />
          ))}
        </div>
      </LoadingBoundary>
    );
  }

  if (error) {
    return (
      <div className="container pp-page">
        <ErrorState title="Could not load profile" message={error} onRetry={() => loadProfile()} />
      </div>
    );
  }

  if (notFound || !profile?.user) {
    return (
      <div className="container pp-page">
        <EmptyState
          icon={Shield}
          title="Profile not found"
          description="The professional profile you requested does not exist or may have been removed."
          action={
            <Link to="/" className="sn-btn sn-btn--primary">
              Back to home
            </Link>
          }
        />
      </div>
    );
  }

  const { user, services = [] } = profile;
  const providerDetails = user.providerDetails || user.providerProfile || {};
  const hasRealRating = Number(providerDetails.reviewCount) > 0 && Number(providerDetails.rating) > 0;
  const avatarFallback = `https://ui-avatars.com/api/?name=${encodeURIComponent(
    user.name || 'Provider'
  )}&background=e9eaed&color=000000&size=192`;
  const avatarSrc =
    user.avatar && user.avatar.startsWith('http') ? user.avatar : avatarFallback;

  const memberYear = user.createdAt ? new Date(user.createdAt).getFullYear() : null;

  return (
    <div className="container pp-page">
      <nav aria-label="Breadcrumb" className="pp-breadcrumb">
        <Link to="/">Home</Link>
        <span aria-hidden="true">/</span>
        <span className="pp-breadcrumb__current">{user.name}</span>
      </nav>

      <header className="prof-header">
        <img
          src={avatarSrc}
          alt={user.name}
          width="96"
          height="96"
          className="prof-avatar"
          onError={(e) => {
            e.currentTarget.src = avatarFallback;
          }}
        />

        <div className="prof-info">
          <div className="prof-top-row">
            <div>
              <div className="prof-name-row">
                <h1 className="text-h1">{user.name}</h1>
                {providerDetails.isApproved && (
                  <span className="prof-verified">
                    <CheckCircle size={13} aria-hidden="true" /> Verified provider
                  </span>
                )}
              </div>
              {user.username && <p className="prof-handle">@{user.username}</p>}
            </div>

            <div className="prof-actions">
              <Button variant="outline" size="sm" onClick={handleShare} aria-label="Share profile">
                <Share2 size={16} aria-hidden="true" /> Share
              </Button>
              <Link to={`/chat?provider=${user._id}`} className="sn-btn sn-btn--primary sn-btn--sm">
                <MessageSquare size={16} aria-hidden="true" /> Contact
              </Link>
            </div>
          </div>

          <div className="prof-meta-strip">
            {providerDetails.title && (
              <span className="prof-meta-item">
                <Briefcase size={15} color="var(--text-muted)" aria-hidden="true" />
                {providerDetails.title}
              </span>
            )}
            {user.address?.city && (
              <span className="prof-meta-item">
                <MapPin size={15} color="var(--text-muted)" aria-hidden="true" />
                {user.address.city}
              </span>
            )}
            {hasRealRating && (
              <span className="prof-meta-item">
                <Star size={15} fill="#b45309" color="#b45309" aria-hidden="true" />
                <strong style={{ color: 'var(--text-primary)' }}>
                  {Number(providerDetails.rating).toFixed(1)}
                </strong>
                <span>({providerDetails.reviewCount} reviews)</span>
              </span>
            )}
            {memberYear && (
              <span className="prof-meta-item">
                <Calendar size={15} color="var(--text-muted)" aria-hidden="true" />
                Member since {memberYear}
              </span>
            )}
          </div>

          {providerDetails.about && <p className="prof-bio">{providerDetails.about}</p>}
        </div>
      </header>

      <section aria-labelledby="provider-services-heading">
        <div className="prof-section-head">
          <h2 id="provider-services-heading" className="text-h2">Available services</h2>
          <span className="text-small">
            {services.length} {services.length === 1 ? 'listing' : 'listings'}
          </span>
        </div>

        {services.length === 0 ? (
          <EmptyState
            icon={Award}
            title="No public services yet"
            description="This provider has not published any active services yet."
            action={
              <Link to="/" className="sn-btn sn-btn--outline">
                Browse categories
              </Link>
            }
          />
        ) : (
          <ServiceList services={services} variant="grid" columns={3} />
        )}
      </section>
    </div>
  );
};

export default PublicProfile;
