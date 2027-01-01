import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { ArrowLeft, Trash2, RotateCcw, ExternalLink, Images } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import { LoadingState, EmptyState, ErrorBanner } from '../components/Feedback';

const UserGallery = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all');
  const [deletedUrls, setDeletedUrls] = useState([]);

  const fetchDetails = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const { data: resData } = await api.get(`/api/admin/users/${id}/full-details`);
      setData(resData);
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load gallery data.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) fetchDetails();
  }, [id, fetchDetails]);

  const allImages = useMemo(() => {
    if (!data) return [];
    const imgs = [];
    if (data.user?.avatar && !String(data.user.avatar).includes('placeholder')) {
      imgs.push({ url: data.user.avatar, type: 'profile', source: 'Avatar' });
    }
    if (data.user?.providerDetails?.images) {
      data.user.providerDetails.images.forEach((url) =>
        imgs.push({ url, type: 'identity', source: 'ID or shop photo' })
      );
    }
    if (data.gigs) {
      data.gigs.forEach((gig) => {
        if (gig.images) {
          gig.images.forEach((url) =>
            imgs.push({ url, type: 'gig', source: `Gig: ${gig.title}` })
          );
        }
      });
    }
    return imgs;
  }, [data]);

  const filtered = allImages.filter((img) => {
    const isDeleted = deletedUrls.includes(img.url);
    if (filter === 'deleted') return isDeleted;
    const matchesType = filter === 'all' || img.type === filter;
    return matchesType && !isDeleted;
  });

  if (loading) return <LoadingState label="Loading user media…" />;
  if (error) return <ErrorBanner message={error} onRetry={fetchDetails} />;
  if (!data) {
    return (
      <EmptyState
        title="User not found"
        description="Return to the users list to choose another account."
        action={<Button variant="secondary" onClick={() => navigate('/users')}>Back to users</Button>}
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title={`${data.user.name} media`}
        description="Images attached to this account, ID verification, and listed services."
        back={
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate(`/users/${id}`)}
            icon={<ArrowLeft size={16} strokeWidth={1.5} />}
          >
            Back to profile
          </Button>
        }
      />

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Image categories">
            {[
              { key: 'all', label: 'All' },
              { key: 'gig', label: 'Gigs' },
              { key: 'identity', label: 'ID and shop' },
              { key: 'profile', label: 'Profile' },
              { key: 'deleted', label: 'Removed', count: deletedUrls.length > 0 ? deletedUrls.length : null },
            ].map((tab) => (
              <Button
                key={tab.key}
                variant="tab"
                role="tab"
                aria-selected={filter === tab.key}
                active={filter === tab.key}
                count={tab.count}
                onClick={() => setFilter(tab.key)}
              >
                {tab.label}
              </Button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <EmptyState
            icon={<Images size={28} strokeWidth={1.5} />}
            title="No images found"
            description="No images match the selected category."
          />
        ) : (
          <div className="media-grid">
            {filtered.map((img, idx) => (
              <article key={`${img.url}-${idx}`} className="media-item">
                <div className="media-item__frame">
                  <img
                    src={img.url}
                    alt={img.source}
                    loading={idx < 4 ? 'eager' : 'lazy'}
                    fetchPriority={idx === 0 ? 'high' : undefined}
                    className="media-item__img"
                  />
                  <div className="media-item__actions">
                    <Button
                      variant="icon"
                      title="Open original"
                      onClick={() => window.open(img.url, '_blank', 'noopener,noreferrer')}
                      icon={<ExternalLink size={15} strokeWidth={1.5} />}
                    />
                    {filter === 'deleted' ? (
                      <Button
                        variant="icon"
                        className="sn-btn--icon-success"
                        title="Restore image"
                        onClick={() => setDeletedUrls((prev) => prev.filter((u) => u !== img.url))}
                        icon={<RotateCcw size={15} strokeWidth={1.5} />}
                      />
                    ) : (
                      <Button
                        variant="icon"
                        className="sn-btn--icon-danger"
                        title="Remove from view"
                        onClick={() => setDeletedUrls((prev) => [...prev, img.url])}
                        icon={<Trash2 size={15} strokeWidth={1.5} />}
                      />
                    )}
                  </div>
                </div>
                <div className="media-item__caption">
                  <span className="media-item__name">{img.source}</span>
                  <span className="media-item__meta">
                    <span>{img.type === 'identity' ? 'ID and shop' : img.type.charAt(0).toUpperCase() + img.type.slice(1)}</span>
                  </span>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

export default UserGallery;
