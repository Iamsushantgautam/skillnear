import React, { useState, useEffect, useCallback } from 'react';
import api from '../utils/api';
import { formatAdminApiError } from '../utils/adminErrors';
import { confirmAction, showToast } from '../components/DialogProvider';
import { Images, Search, ExternalLink, Trash2, RotateCcw, X, Folder, ArrowLeft } from 'lucide-react';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import { EmptyState, ErrorBanner } from '../components/Feedback';
import { LoadingBoundary, SkeletonMedia, SkeletonText } from '../components/Skeleton';

const MediaGallery = () => {
  const [media, setMedia] = useState([]);
  const [deletedItems, setDeletedItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [isFallback, setIsFallback] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [filter, setFilter] = useState('all');
  const [profileFolder, setProfileFolder] = useState('');

  const fetchMedia = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      let cursor;
      const seen = new Set();
      const collected = new Map();
      do {
        const { data } = await api.get('/api/admin/media', { params: { imagesOnly: true, includeProfileOwners: true, maxResults: 500, ...(cursor ? { nextCursor: cursor } : {}) } });
        if (!data.success) throw new Error(data.message || 'Could not load media.');
        for (const item of data.resources || []) collected.set(item.asset_id, item);
        setIsFallback(Boolean(data.isFallback));
        cursor = data.nextCursor;
        if (cursor && seen.has(cursor)) break;
        if (cursor) seen.add(cursor);
      } while (cursor);
      setMedia(Array.from(collected.values()));
    } catch (err) {
      setError(formatAdminApiError(err, 'Could not load media vault.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMedia();
  }, [fetchMedia]);

  const handleDelete = (item) => {
    setMedia((prev) => prev.filter((m) => m.asset_id !== item.asset_id));
    setDeletedItems((prev) => [item, ...prev]);
  };

  const handleRestore = (item) => {
    setDeletedItems((prev) => prev.filter((m) => m.asset_id !== item.asset_id));
    setMedia((prev) => [item, ...prev]);
  };

  const handlePermanentDelete = async (publicId) => {
    await confirmAction({
      title: 'Delete image permanently',
      message: 'This image will be permanently deleted from Cloudinary storage.',
      targetLabel: publicId,
      consequences: 'This cannot be undone. Any profile or listing referencing this URL will show a broken image.',
      tone: 'danger',
      confirmLabel: 'Delete permanently',
      onConfirm: async () => {
        setActionError(null);
        const { data } = await api.delete(`/api/admin/media?publicId=${encodeURIComponent(publicId)}`);
        if (!data.success) {
          throw new Error(data.message || 'Failed to delete from Cloudinary.');
        }
        setDeletedItems((prev) => prev.filter((m) => m.public_id !== publicId));
        showToast({ message: 'Image permanently deleted.', tone: 'success' });
      },
    });
  };

  const getFilteredMedia = () => {
    let list = filter === 'trash' ? deletedItems : media;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      list = list.filter((item) => String(item.public_id).toLowerCase().includes(q) || (item.profileOwners || []).some(owner => owner.toLowerCase().includes(q)));
    }
    if (filter === 'profile') {
      list = list.filter(item => profileFolder ? (item.profileOwners || []).includes(profileFolder) : (item.profileOwners || []).length > 0);
    }
    return list;
  };

  const displayMedia = getFilteredMedia();
  const profileFolders = new Map();
  if (filter === 'profile' && !profileFolder) {
    for (const item of displayMedia) for (const owner of item.profileOwners || []) {
      profileFolders.set(owner, (profileFolders.get(owner) || 0) + 1);
    }
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Media vault"
        description={
          isFallback
            ? 'Showing root Cloudinary assets because the skillnear folder was not found.'
            : 'Uploaded files stored in the skillnear Cloudinary folder.'
        }
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={loading}
            onClick={fetchMedia}
            icon={<RotateCcw size={15} strokeWidth={1.5} />}
          >
            Sync cloud
          </Button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={fetchMedia} />}
      {actionError && <ErrorBanner message={actionError} />}

      <section className="section-block">
        <div className="toolbar">
          <div className="tab-row" role="tablist" aria-label="Media filters">
            {[
              { key: 'all', label: 'All' },
              { key: 'profile', label: 'Profile' },
              { key: 'trash', label: 'Trash', count: deletedItems.length > 0 ? deletedItems.length : null },
            ].map((tab) => (
              <Button
                key={tab.key}
                variant="tab"
                role="tab"
                aria-selected={filter === tab.key}
                active={filter === tab.key}
                count={tab.count}
                onClick={() => { setProfileFolder(''); setFilter(tab.key); }}
              >
                {tab.label}
              </Button>
            ))}
          </div>

          <div className="search-wrap">
            <Search size={16} strokeWidth={1.5} className="search-wrap__icon" aria-hidden="true" />
            <label htmlFor="media-search" className="visually-hidden">Search media files</label>
            <input
              id="media-search"
              type="search"
              placeholder="Search filename or username"
              className="input-field input-field--search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>
        </div>

        {filter === 'profile' && profileFolder && (
          <div className="media-folder-breadcrumb">
            <Button variant="secondary" size="sm" icon={<ArrowLeft size={15} />} onClick={() => setProfileFolder('')}>Profile folders</Button>
            <span>{profileFolder}</span>
          </div>
        )}
        {loading ? (
          <LoadingBoundary loading label="Loading media assets…" className="media-grid">
            {Array.from({ length: 8 }).map((_, idx) => (
              <article key={idx} className="media-item" aria-hidden="true">
                <div className="media-item__frame">
                  <SkeletonMedia loading width="100%" height="100%" radius={0} className="media-item__img" />
                </div>
                <div style={{ padding: '8px 10px' }}>
                  <SkeletonText loading width="70%" height={12} />
                </div>
              </article>
            ))}
          </LoadingBoundary>
        ) : displayMedia.length === 0 ? (
          <EmptyState
            icon={<Images size={28} strokeWidth={1.5} />}
            title="No media assets"
            description="No assets match your active filter or search term."
          />
        ) : filter === 'profile' && !profileFolder ? (
          <div className="media-grid">
            {Array.from(profileFolders.entries()).sort(([a], [b]) => a.localeCompare(b)).map(([username, count]) => (
              <button type="button" key={username} className="media-folder-card" onClick={() => { setProfileFolder(username); setSearchTerm(''); }}>
                <Folder size={30} strokeWidth={1.5} aria-hidden="true" />
                <span className="media-item__name">{username}</span>
                <span className="media-item__meta">{count} {count === 1 ? 'image' : 'images'}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="media-grid">
            {displayMedia.map((item, idx) => {
              const name = item.public_id.split('/').pop();
              return (
                <article key={item.asset_id} className="media-item">
                  <div className="media-item__frame">
                    <img
                      src={item.secure_url}
                      alt={name}
                      width={item.width || 320}
                      height={item.height || 240}
                      loading={idx < 4 ? 'eager' : 'lazy'}
                      fetchPriority={idx === 0 ? 'high' : undefined}
                      className="media-item__img"
                    />
                    {filter === 'trash' && <span className="media-item__tag">Trash</span>}
                    <div className="media-item__actions">
                      {filter === 'trash' ? (
                        <>
                          <Button
                            variant="icon"
                            className="sn-btn--icon-success"
                            title="Restore image"
                            onClick={() => handleRestore(item)}
                            icon={<RotateCcw size={15} strokeWidth={1.5} />}
                          />
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            title="Delete permanently"
                            onClick={() => handlePermanentDelete(item.public_id)}
                            icon={<X size={15} strokeWidth={1.5} />}
                          />
                        </>
                      ) : (
                        <>
                          <Button
                            variant="icon"
                            title="Open original"
                            onClick={() => window.open(item.secure_url, '_blank', 'noopener,noreferrer')}
                            icon={<ExternalLink size={15} strokeWidth={1.5} />}
                          />
                          <Button
                            variant="icon"
                            className="sn-btn--icon-danger"
                            title="Move to trash"
                            onClick={() => handleDelete(item)}
                            icon={<Trash2 size={15} strokeWidth={1.5} />}
                          />
                        </>
                      )}
                    </div>
                  </div>
                  <div className="media-item__caption">
                    <span className="media-item__name" title={item.public_id}>{name}</span>
                    <div className="media-item__meta">
                      <span>{item.width}x{item.height} {item.format?.toUpperCase()}</span>
                      <span>{(item.bytes / 1024).toFixed(1)} KB</span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};

export default MediaGallery;
