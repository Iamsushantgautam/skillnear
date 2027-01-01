import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  ExternalLink,
  Globe,
  Github,
  Linkedin,
  Instagram,
  RefreshCcw,
} from 'lucide-react';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../../components/ui/Skeleton';
import '../../styles/Founder.css';
import { formatDateOnly } from '../../utils/bookingTime';

const FOUNDER_API_URL = 'https://sushant-profile-hub.vercel.app/api/custom/founder-page';

const isSafeUrl = (value) => {
  if (!value || typeof value !== 'string') return false;
  return value.startsWith('https://') || value.startsWith('http://');
};

const getInitials = (name = '') => {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'F';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
};

const WorkIcon = ({ src, name }) => {
  const [failed, setFailed] = useState(false);

  if (!isSafeUrl(src) || failed) {
    return (
      <span className="founder-work-icon founder-work-icon--fallback" aria-hidden="true">
        {getInitials(name)}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width="36"
      height="36"
      className="founder-work-icon"
      onError={() => setFailed(true)}
    />
  );
};

const WorkItem = ({ item, primaryLabel, primaryUrl, showLinks }) => {
  const hasPrimary = showLinks && isSafeUrl(primaryUrl);
  const hasRepo = showLinks && isSafeUrl(item.repoUrl) && item.repoUrl !== primaryUrl;

  return (
    <article className="founder-work-item">

      <div className="founder-work-head">
        <WorkIcon src={item.iconUrl} name={item.name} />
        <div className="founder-work-titles">
          <h3 className="founder-work-name">{item.name}</h3>
          {item.subtitle && <p className="founder-work-subtitle">{item.subtitle}</p>}
        </div>
      </div>

      {item.description && <p className="founder-work-desc">{item.description}</p>}

      {Array.isArray(item.points) && item.points.length > 0 && (
        <ul className="founder-work-points">
          {item.points.map((pt, idx) => (
            <li key={idx}>{pt}</li>
          ))}
        </ul>
      )}

      {(hasPrimary || hasRepo) && (
        <div className="founder-work-links">
          {hasPrimary && (
            <a
              href={primaryUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="founder-work-link"
            >
              {primaryLabel}
              <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
          )}
          {hasRepo && (
            <a
              href={item.repoUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="founder-work-link"
            >
              Source code
              <Github size={14} strokeWidth={1.75} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </article>
  );
};

const PORTFOLIO_HOVER_DURATION = 1000;

const PortfolioHoverLink = ({ href }) => {
  const timer = useRef(null);
  const [filling, setFilling] = useState(false);

  const resetFill = () => {
    window.clearTimeout(timer.current);
    timer.current = null;
    setFilling(false);
  };

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const startFill = (event) => {
    if (event.pointerType !== 'mouse' || !window.matchMedia('(hover: hover) and (pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    window.clearTimeout(timer.current);
    setFilling(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      window.location.assign(href);
    }, PORTFOLIO_HOVER_DURATION);
  };

  return (
    <a href={href} target="_blank" rel="noopener noreferrer"
      className={`founder-btn founder-btn--secondary founder-portfolio-button${filling ? ' is-filling' : ''}`}
      onPointerEnter={startFill}
      onPointerLeave={resetFill}
      onPointerCancel={resetFill}
      onBlur={resetFill}
      onClick={resetFill}
    >
      <span className="founder-portfolio-label">Visit Portfolio</span>
      <span className="founder-portfolio-label founder-portfolio-label--filled" aria-hidden="true">Visit Portfolio</span>
    </a>
  );
};

const Founder = () => {
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [photoFailed, setPhotoFailed] = useState(false);

  const loadFounder = useCallback(async (signal) => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(FOUNDER_API_URL, { signal });
      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}.`);
      }
      const json = await response.json();
      if (!json?.ok || !json?.data?.profile) {
        throw new Error('The founder profile response was incomplete.');
      }
      setPayload(json);
      setPhotoFailed(false);
    } catch (err) {
      if (err.name === 'AbortError') return;
      setError(err.message || 'Could not load founder details.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadFounder(controller.signal);
    return () => controller.abort();
  }, [loadFounder]);

  if (loading) {
    const cachedData = payload?.data;
    const renderWorkSkeleton = (headingId, count) => (
      <section className="founder-section" aria-labelledby={headingId}>
        <div className="founder-section__head">
          <SkeletonText width={200} height={24} />
          <SkeletonText width={64} height={14} />
        </div>
        <div className="founder-work-grid">
          {Array.from({ length: count }, (_, index) => (
            <article className="founder-work-item" key={index}>
              <div className="founder-work-head">
                <SkeletonMedia width={36} height={36} radius={8} className="founder-skeleton-icon" />
                <div className="founder-work-titles founder-skeleton-titles">
                  <SkeletonText width="78%" height={17} />
                  <SkeletonText width="55%" height={13} />
                </div>
              </div>
              <SkeletonText lines={3} width="100%" lastLineWidth="75%" height={14} gap={8} />
              <div className="founder-work-links">
                <SkeletonText width={92} height={14} />
                <SkeletonText width={82} height={14} />
              </div>
            </article>
          ))}
        </div>
      </section>
    );
    const toolsCount = cachedData ? (cachedData.visibility?.tools === false ? 0 : cachedData.tools?.length || 0) : 3;
    const extensionsCount = cachedData ? (cachedData.visibility?.extensions === false ? 0 : cachedData.extensions?.length || 0) : 3;
    return (
      <div className="founder-page">
        <LoadingBoundary loading label="Loading founder profile" className="founder-container">
          <section className="founder-hero">
            <div className="founder-hero__body">
              <SkeletonText width="min(85%, 340px)" height={44} />
              <SkeletonText width="42%" height={16} />
              <SkeletonText lines={3} width="100%" lastLineWidth="68%" height={16} gap={10} />
              <div className="founder-actions">
                <SkeletonMedia width={152} height={42} radius={8} />
              </div>
              <div className="founder-socials">
                {[0, 1, 2].map((index) => <SkeletonText key={index} width={82} height={16} />)}
              </div>
            </div>
            <div className="founder-photo-wrap">
              <SkeletonMedia width="100%" height="100%" radius={12} />
            </div>
          </section>
          <section className="founder-section">
            <div className="founder-section__head">
              <SkeletonText width={95} height={24} />
            </div>
            <div className="founder-about-grid">
              <div className="founder-about-copy">
                <SkeletonText lines={4} width="100%" lastLineWidth="70%" height={16} gap={11} />
                <SkeletonText lines={3} width="100%" lastLineWidth="78%" height={16} gap={11} />
              </div>
            </div>
          </section>
          {toolsCount > 0 && renderWorkSkeleton('founder-tools-heading', toolsCount)}
          {extensionsCount > 0 && renderWorkSkeleton('founder-extensions-heading', extensionsCount)}
          <SkeletonText width="min(100%, 210px)" height={13} />
        </LoadingBoundary>
      </div>
    );
  }


  if (error || !payload?.data?.profile) {
    return (
      <div className="founder-page">
        <div className="founder-container">
          <section className="founder-state" role="alert">
            <h1>Founder profile unavailable</h1>
            <p>{error || 'No founder details were returned by the profile service.'}</p>
            <div className="founder-actions">
              <button
                type="button"
                className="founder-btn founder-btn--primary"
                onClick={() => loadFounder()}
              >
                <RefreshCcw size={16} strokeWidth={1.75} aria-hidden="true" />
                Retry
              </button>
              <Link to="/about" className="founder-btn founder-btn--secondary">
                About SkillNear
              </Link>
            </div>
          </section>
        </div>
      </div>
    );
  }

  const { profile, visibility = {}, tools = [], extensions = [] } = payload.data;
  const showProjectLinks = visibility.projectLinks !== false;
  const sortedTools = [...tools].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const sortedExtensions = [...extensions].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const portfolioUrl = isSafeUrl(profile.websites?.portfolio) ? profile.websites.portfolio : '';
  const socialLinks = profile.socialLinks || {};
  const additionalSocials = Array.isArray(socialLinks.additional)
    ? socialLinks.additional.filter((s) => isSafeUrl(s?.url))
    : [];

  return (
    <div className="founder-page">
      <div className="founder-container">

        {/* Hero */}
        <section className="founder-hero" aria-labelledby="founder-name-heading">
          <div className="founder-hero__body">
            <h1 id="founder-name-heading" className="founder-name">
              {profile.fullName || [profile.firstName, profile.middleName, profile.lastName].filter(Boolean).join(' ')}
            </h1>
            {profile.role && <p className="founder-role">{profile.role}</p>}
            {profile.shortBio && <p className="founder-short-bio">{profile.shortBio}</p>}

            <div className="founder-actions">
              {portfolioUrl && (
                <PortfolioHoverLink href={portfolioUrl} />
              )}
            </div>

            <div className="founder-socials">
              {isSafeUrl(socialLinks.linkedin) && (
                <a href={socialLinks.linkedin} target="_blank" rel="noopener noreferrer" className="founder-social-link">
                  <Linkedin size={16} strokeWidth={1.75} aria-hidden="true" />
                  LinkedIn
                </a>
              )}
              {isSafeUrl(socialLinks.github) && (
                <a href={socialLinks.github} target="_blank" rel="noopener noreferrer" className="founder-social-link">
                  <Github size={16} strokeWidth={1.75} aria-hidden="true" />
                  GitHub
                </a>
              )}
              {isSafeUrl(socialLinks.instagram) && (
                <a href={socialLinks.instagram} target="_blank" rel="noopener noreferrer" className="founder-social-link">
                  <Instagram size={16} strokeWidth={1.75} aria-hidden="true" />
                  Instagram
                </a>
              )}
              {additionalSocials.map((item, idx) => (
                <a key={idx} href={item.url} target="_blank" rel="noopener noreferrer" className="founder-social-link">
                  <Globe size={16} strokeWidth={1.75} aria-hidden="true" />
                  {item.label || item.name || 'Link'}
                </a>
              ))}
            </div>
          </div>

          <div className="founder-photo-wrap">
            {isSafeUrl(profile.photoUrl) && !photoFailed ? (
              <img
                src={profile.photoUrl}
                alt={profile.fullName || 'Founder portrait'}
                className="founder-photo"
                onError={() => setPhotoFailed(true)}
              />
            ) : (
              <div className="founder-photo-fallback" aria-hidden="true">
                {getInitials(profile.fullName)}
              </div>
            )}
          </div>
        </section>

        {/* About */}
        <section className="founder-section" aria-labelledby="founder-about-heading">
          <div className="founder-section__head">
            <h2 id="founder-about-heading" className="founder-section__title">About</h2>
          </div>

          <div className="founder-about-grid">
            <div className="founder-about-copy">
              {profile.about && <p>{profile.about}</p>}
              {profile.experienceSummary && <p>{profile.experienceSummary}</p>}
            </div>
          </div>
        </section>

        {/* Platforms & Tools */}
        {visibility.tools !== false && sortedTools.length > 0 && (
          <section className="founder-section" aria-labelledby="founder-tools-heading">
            <div className="founder-section__head">
              <h2 id="founder-tools-heading" className="founder-section__title">Platforms and tools</h2>
              <span className="founder-section__meta">{sortedTools.length} listed</span>
            </div>

            <div className="founder-work-grid">
              {sortedTools.map((tool) => (
                <WorkItem
                  key={tool.id || tool.name}
                  item={tool}
                  primaryLabel="Visit site"
                  primaryUrl={tool.liveUrl}
                  showLinks={showProjectLinks}
                />
              ))}
            </div>
          </section>
        )}

        {/* Extensions */}
        {visibility.extensions !== false && sortedExtensions.length > 0 && (
          <section className="founder-section" aria-labelledby="founder-extensions-heading">
            <div className="founder-section__head">
              <h2 id="founder-extensions-heading" className="founder-section__title">Browser extensions</h2>
              <span className="founder-section__meta">{sortedExtensions.length} listed</span>
            </div>

            <div className="founder-work-grid">
              {sortedExtensions.map((ext) => (
                <WorkItem
                  key={ext.id || ext.name}
                  item={ext}
                  primaryLabel="Open extension"
                  primaryUrl={ext.storeUrl}
                  showLinks={showProjectLinks}
                />
              ))}
            </div>
          </section>
        )}

        {payload.generatedAt && (
          <p className="founder-sync-note">
            Profile data updated{' '}
            {formatDateOnly(payload.generatedAt)}
            .
          </p>
        )}
      </div>
    </div>
  );
};

export default Founder;
