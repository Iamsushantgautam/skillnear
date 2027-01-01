import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Search,
  Check,
  Cloud,
  Folder,
  FolderOpen,
  ChevronRight,
  ChevronDown,
  ImageIcon,
  RefreshCw,
} from 'lucide-react';
import api from '../../utils/api';
import Modal from '../Modal';
import Button from '../Button';
import Dropdown from '../Dropdown';
import { FieldError } from '../FormField';
import { formatAdminApiError } from '../../utils/adminErrors';
import {
  validateAdminImageUrl,
  resolveAdminPreviewUrl,
  formatFileSize,
} from '../../utils/mediaUrl';

const PickerThumb = ({ src, alt }) => {
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setBroken(false);
  }, [src]);

  if (!src || broken) {
    return (
      <div className="mpi-thumb__fallback" aria-hidden="true">
        <ImageIcon size={20} strokeWidth={1.5} />
      </div>
    );
  }

  return (
    <>
      {!loaded && <div className="sn-skel mpi-thumb__skel" aria-hidden="true" />}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        className={`mpi-thumb__img${loaded ? ' is-loaded' : ''}`}
        onLoad={() => setLoaded(true)}
        onError={() => setBroken(true)}
      />
    </>
  );
};

const getCleanPublicIdName = (publicId = '') => {
  const parts = String(publicId || '').split('/');
  return parts[parts.length - 1] || publicId;
};

const FolderTreeBranch = ({
  nodes = [],
  depth = 0,
  activeFolder,
  expandedPaths,
  onToggleExpand,
  onSelectFolder,
}) => {
  return nodes.map((node) => {
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    const isExpanded = expandedPaths.has(node.path);
    const isSelected = activeFolder === node.path;

    return (
      <li key={node.path} className="mpi-tree__item">
        <div
          className={`mpi-tree__row${isSelected ? ' is-active' : ''}`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
        >
          {hasChildren ? (
            <button
              type="button"
              className="mpi-tree__toggle"
              aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${node.name}`}
              aria-expanded={isExpanded}
              onClick={() => onToggleExpand(node.path)}
            >
              {isExpanded ? (
                <ChevronDown size={13} strokeWidth={1.8} />
              ) : (
                <ChevronRight size={13} strokeWidth={1.8} />
              )}
            </button>
          ) : (
            <span className="mpi-tree__spacer" aria-hidden="true" />
          )}
          <button
            type="button"
            className="mpi-tree__btn"
            title={node.path}
            onClick={() => onSelectFolder(node.path, hasChildren)}
          >
            {isExpanded && hasChildren ? (
              <FolderOpen size={14} strokeWidth={1.7} aria-hidden="true" className="mpi-tree__icon" />
            ) : (
              <Folder size={14} strokeWidth={1.7} aria-hidden="true" className="mpi-tree__icon" />
            )}
            <span className="mpi-tree__label">{node.name}</span>
            <span className="mpi-tree__count">{node.totalCount}</span>
          </button>
        </div>
        {hasChildren && isExpanded && (
          <ul className="mpi-tree__list">
            <FolderTreeBranch
              nodes={node.children}
              depth={depth + 1}
              activeFolder={activeFolder}
              expandedPaths={expandedPaths}
              onToggleExpand={onToggleExpand}
              onSelectFolder={onSelectFolder}
            />
          </ul>
        )}
      </li>
    );
  });
};

const MultiSourceImagePickerModal = ({
  initialSource = 'cloudinary',
  currentValue = '',
  fieldLabel = 'image',
  onSelect,
  onClose,
}) => {
  const [source, setSource] = useState(initialSource);
  const [search, setSearch] = useState('');
  const [folder, setFolder] = useState('all');

  // Cloudinary state
  const [cloudItems, setCloudItems] = useState([]);
  const [cloudFolders, setCloudFolders] = useState([]);
  const [cloudCursor, setCloudCursor] = useState(null);
  const [cloudLoading, setCloudLoading] = useState(false);
  const [cloudLoadingMore, setCloudLoadingMore] = useState(false);
  const [cloudError, setCloudError] = useState('');

  // Project assets state (exact folder tree + breadcrumbs + auto/explicit refresh)
  const [projectItems, setProjectItems] = useState([]);
  const [projectFolders, setProjectFolders] = useState([]);
  const [folderTree, setFolderTree] = useState([]);
  const [expandedPaths, setExpandedPaths] = useState(() => new Set(['src/assets', 'public']));
  const [totalAllAssets, setTotalAllAssets] = useState(0);
  const [customerOrigin, setCustomerOrigin] = useState('');
  const [serveLocally, setServeLocally] = useState(true);
  const [projectLoading, setProjectLoading] = useState(false);
  const [projectRefreshing, setProjectRefreshing] = useState(false);
  const [projectError, setProjectError] = useState('');
  const [projectIssues, setProjectIssues] = useState([]);
  const [issuesSummary, setIssuesSummary] = useState({ missingCount: 0, ambiguousCount: 0 });
  const [resolvingIssueId, setResolvingIssueId] = useState('');

  // Selection & manual path entry
  const [selectedUrl, setSelectedUrl] = useState(String(currentValue || '').trim());
  const [selectedMeta, setSelectedMeta] = useState(null);
  const [manualPath, setManualPath] = useState('');
  const [manualError, setManualError] = useState('');

  const loadCloudinary = useCallback(async ({ cursor = null, append = false } = {}) => {
    if (append) setCloudLoadingMore(true);
    else setCloudLoading(true);
    setCloudError('');
    try {
      const params = new URLSearchParams({
        scope: 'all',
        imagesOnly: 'true',
        maxResults: '100',
      });
      if (folder !== 'all') params.set('folder', folder);
      if (search.trim()) params.set('search', search.trim());
      if (cursor) params.set('nextCursor', cursor);

      const { data } = await api.get(`/api/admin/media?${params.toString()}`);
      const list = Array.isArray(data?.resources) ? data.resources : [];
      setCloudItems((prev) => {
        if (!append) return list;
        const seen = new Set(prev.map((item) => item.public_id || item.secure_url));
        return [...prev, ...list.filter((item) => !seen.has(item.public_id || item.secure_url))];
      });
      if (Array.isArray(data?.folders)) setCloudFolders(data.folders);
      setCloudCursor(data?.nextCursor || null);
    } catch (err) {
      setCloudError(formatAdminApiError(err, 'Unable to load Cloudinary media library.'));
    } finally {
      setCloudLoading(false);
      setCloudLoadingMore(false);
    }
  }, [folder, search]);

  const applyProjectPayload = useCallback((data) => {
    setProjectItems(Array.isArray(data?.assets) ? data.assets : []);
    setProjectFolders(Array.isArray(data?.folders) ? data.folders : []);
    setFolderTree(Array.isArray(data?.folderTree) ? data.folderTree : []);
    setTotalAllAssets(Number(data?.totalAll ?? data?.total ?? 0));
    setCustomerOrigin(String(data?.customerOrigin || ''));
    setServeLocally(data?.serveLocally !== false);
    setProjectIssues(Array.isArray(data?.issues) ? data.issues : []);
    setIssuesSummary(
      data?.issuesSummary || { missingCount: 0, ambiguousCount: 0 }
    );
  }, []);

  const handleResolveIssue = useCallback(async (assetId, { targetUrl = '', targetRelPath = '' } = {}) => {
    if (!assetId || resolvingIssueId) return;
    setResolvingIssueId(assetId);
    setProjectError('');
    try {
      const { data } = await api.post(
        `/api/admin/media/project-assets/${encodeURIComponent(assetId)}/resolve`,
        { targetUrl, targetRelPath }
      );
      applyProjectPayload(data);
    } catch (err) {
      setProjectError(formatAdminApiError(err, 'Failed to resolve asset reference.'));
    } finally {
      setResolvingIssueId('');
    }
  }, [resolvingIssueId, applyProjectPayload]);

  const loadProjectAssets = useCallback(async ({ explicitRefresh = false } = {}) => {
    if (explicitRefresh) setProjectRefreshing(true);
    else setProjectLoading(true);
    setProjectError('');
    try {
      if (explicitRefresh) {
        const { data } = await api.post('/api/admin/media/project-assets/refresh', {
          folder: folder !== 'all' ? folder : '',
          search: search.trim(),
          recursive: folder !== 'all',
        });
        applyProjectPayload(data);
      } else {
        const params = new URLSearchParams();
        if (folder !== 'all') {
          params.set('folder', folder);
          params.set('recursive', '1');
        }
        if (search.trim()) params.set('search', search.trim());
        const qs = params.toString();
        const { data } = await api.get(`/api/admin/media/project-assets${qs ? `?${qs}` : ''}`);
        applyProjectPayload(data);
      }
    } catch (err) {
      setProjectError(formatAdminApiError(err, 'Unable to load project assets.'));
    } finally {
      setProjectLoading(false);
      setProjectRefreshing(false);
    }
  }, [folder, search, applyProjectPayload]);

  useEffect(() => {
    setFolder('all');
    setSearch('');
  }, [source]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (source === 'cloudinary') loadCloudinary();
      else loadProjectAssets();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [source, loadCloudinary, loadProjectAssets]);

  const handleToggleExpand = useCallback((path) => {
    setExpandedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const handleSelectFolder = useCallback((path, hasChildren = false) => {
    setFolder(path);
    if (hasChildren) {
      setExpandedPaths((prev) => {
        const next = new Set(prev);
        next.add(path);
        return next;
      });
    }
  }, []);

  const folderOptions = useMemo(() => {
    const list = source === 'cloudinary' ? cloudFolders : projectFolders;
    return [
      { value: 'all', label: source === 'cloudinary' ? 'All folders' : 'All asset folders' },
      ...list.map((f) => ({ value: f, label: f })),
    ];
  }, [source, cloudFolders, projectFolders]);

  const breadcrumbs = useMemo(() => {
    if (source !== 'project' || folder === 'all') return [];
    const parts = folder.split('/').filter(Boolean);
    const items = [];
    let acc = '';
    for (let i = 0; i < parts.length; i += 1) {
      // Preserve logical root prefix "src/assets" as a single root breadcrumb
      if (i === 0 && parts[0] === 'src' && parts[1] === 'assets') {
        acc = 'src/assets';
        items.push({ label: 'src/assets', path: acc });
        i = 1;
        continue;
      }
      acc = acc ? `${acc}/${parts[i]}` : parts[i];
      items.push({ label: parts[i], path: acc });
    }
    return items;
  }, [source, folder]);

  const handleManualApply = () => {
    const trimmed = manualPath.trim();
    if (!trimmed) {
      setManualError('Enter a valid asset path (e.g. /images/categories/plumbers.png).');
      return;
    }
    const check = validateAdminImageUrl(trimmed);
    if (!check.valid) {
      setManualError(check.error);
      return;
    }
    setManualError('');
    setSelectedUrl(check.normalized);
    setSelectedMeta({
      name: trimmed.split('/').pop() || trimmed,
      sourceLabel: check.normalized.startsWith('http') ? 'External URL' : 'Project asset',
      previewUrl: serveLocally
        ? resolveAdminPreviewUrl(check.normalized)
        : resolveAdminPreviewUrl(check.normalized, customerOrigin),
    });
  };

  const handleConfirm = () => {
    if (!selectedUrl) return;
    const check = validateAdminImageUrl(selectedUrl);
    if (!check.valid) {
      setManualError(check.error);
      return;
    }
    onSelect({
      url: check.normalized,
      assetId: selectedMeta?.assetId || '',
      version: selectedMeta?.version || '',
      sourceType: source,
      customerOrigin,
      serveLocally,
    });
  };

  const activeItems = source === 'cloudinary' ? cloudItems : projectItems;
  const activeLoading = source === 'cloudinary' ? cloudLoading : projectLoading || projectRefreshing;
  const activeError = source === 'cloudinary' ? cloudError : projectError;

  const groupedProjectAssets = useMemo(() => {
    if (source !== 'project') return [];
    const groups = new Map();
    for (const item of projectItems) {
      const key = item.folderPath || item.folder || 'public';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(item);
    }
    return Array.from(groups.entries());
  }, [source, projectItems]);

  const selectedPreviewSrc = useMemo(() => {
    if (selectedMeta?.previewUrl) return selectedMeta.previewUrl;
    if (!selectedUrl) return '';
    return serveLocally
      ? resolveAdminPreviewUrl(selectedUrl)
      : resolveAdminPreviewUrl(selectedUrl, customerOrigin);
  }, [selectedMeta, selectedUrl, serveLocally, customerOrigin]);

  return (
    <Modal title={`Choose ${fieldLabel.toLowerCase()}`} onClose={onClose} size="xl">
      <div className="mpi-root">
        <div className="mpi-tabs" role="tablist" aria-label="Image sources">
          <button
            type="button"
            role="tab"
            aria-selected={source === 'cloudinary'}
            className={`sn-btn sn-btn--tab${source === 'cloudinary' ? ' is-active' : ''}`}
            onClick={() => setSource('cloudinary')}
          >
            <Cloud size={14} strokeWidth={1.7} aria-hidden="true" />
            <span>Cloudinary Gallery</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={source === 'project'}
            className={`sn-btn sn-btn--tab${source === 'project' ? ' is-active' : ''}`}
            onClick={() => setSource('project')}
          >
            <FolderOpen size={14} strokeWidth={1.7} aria-hidden="true" />
            <span>Project Assets</span>
          </button>
        </div>

        <div className="mpi-filters">
          <div className="search-wrap mpi-search">
            <Search size={15} strokeWidth={1.6} className="search-wrap__icon" aria-hidden="true" />
            <input
              type="search"
              className="input-field input-field--search"
              placeholder={
                source === 'cloudinary'
                  ? 'Search file name or folder…'
                  : 'Search exact file name, folder, or path…'
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="mpi-folder">
            <Dropdown
              value={folder}
              onChange={(val) => setFolder(val)}
              options={folderOptions}
              ariaLabel="Filter by folder"
              searchable={folderOptions.length > 8}
              size="md"
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            loading={activeLoading}
            title={source === 'project' ? 'Rescan folders and rebuild asset manifest' : 'Refresh list'}
            onClick={() =>
              source === 'cloudinary'
                ? loadCloudinary()
                : loadProjectAssets({ explicitRefresh: true })
            }
            icon={<RefreshCw size={14} strokeWidth={1.7} />}
          >
            {source === 'project' ? 'Refresh Assets' : 'Refresh'}
          </Button>
        </div>

        {source === 'project' && projectIssues.length > 0 && (
          <div
            role="alert"
            style={{
              marginBottom: 10,
              padding: '10px 12px',
              borderRadius: 12,
              border: '1px solid #f5c2c7',
              background: '#fef2f2',
              fontSize: 12,
              color: '#7f1d1d',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <strong>
              {issuesSummary.missingCount > 0 ? `${issuesSummary.missingCount} missing` : ''}
              {issuesSummary.missingCount > 0 && issuesSummary.ambiguousCount > 0 ? ' · ' : ''}
              {issuesSummary.ambiguousCount > 0 ? `${issuesSummary.ambiguousCount} ambiguous` : ''}{' '}
              managed asset{projectIssues.length === 1 ? '' : 's'} flagged — select a target to resolve without guessing:
            </strong>
            {projectIssues.slice(0, 6).map((issue) => (
              <div
                key={issue.assetId}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span className="mono" style={{ fontWeight: 600 }}>{issue.relPath || issue.url}</span>
                <span style={{ opacity: 0.8 }}>({issue.status})</span>
                {issue.status === 'ambiguous' &&
                  (issue.candidates || []).map((cand) => (
                    <button
                      key={cand.relPath || cand.url}
                      type="button"
                      disabled={resolvingIssueId === issue.assetId}
                      onClick={() =>
                        handleResolveIssue(issue.assetId, {
                          targetUrl: cand.url,
                          targetRelPath: cand.relPath,
                        })
                      }
                      style={{
                        border: '1px solid #991b1b',
                        background: '#ffffff',
                        color: '#7f1d1d',
                        borderRadius: 999,
                        padding: '2px 8px',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      Use {cand.relPath}
                    </button>
                  ))}
                {issue.status === 'missing' && selectedUrl && (
                  <button
                    type="button"
                    disabled={resolvingIssueId === issue.assetId}
                    onClick={() =>
                      handleResolveIssue(issue.assetId, { targetUrl: selectedUrl })
                    }
                    style={{
                      border: '1px solid #991b1b',
                      background: '#ffffff',
                      color: '#7f1d1d',
                      borderRadius: 999,
                      padding: '2px 8px',
                      fontSize: 11,
                      cursor: 'pointer',
                    }}
                  >
                    Replace with selected
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        {source === 'project' && (
          <div className="mpi-manual">
            <div className="mpi-manual__row">
              <input
                type="text"
                className={`input-field${manualError ? ' is-invalid' : ''}`}
                placeholder="Or enter a deployable path, e.g. /images/categories/plumbers.png"
                value={manualPath}
                onChange={(e) => {
                  setManualPath(e.target.value);
                  if (manualError) setManualError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleManualApply();
                  }
                }}
              />
              <Button variant="secondary" size="sm" onClick={handleManualApply}>
                Use path
              </Button>
            </div>
            <FieldError error={manualError} />
          </div>
        )}

        <div className={source === 'project' ? 'mpi-project-layout' : 'mpi-body'}>
          {source === 'project' && (
            <aside className="mpi-tree" aria-label="Asset folders">
              <button
                type="button"
                className={`mpi-tree__all${folder === 'all' ? ' is-active' : ''}`}
                onClick={() => setFolder('all')}
              >
                <FolderOpen size={14} strokeWidth={1.7} aria-hidden="true" />
                <span>All assets</span>
                <span className="mpi-tree__count">{totalAllAssets}</span>
              </button>
              <ul className="mpi-tree__list">
                <FolderTreeBranch
                  nodes={folderTree}
                  depth={0}
                  activeFolder={folder}
                  expandedPaths={expandedPaths}
                  onToggleExpand={handleToggleExpand}
                  onSelectFolder={handleSelectFolder}
                />
              </ul>
            </aside>
          )}

          <div className={source === 'project' ? 'mpi-project-main' : ''}>
            {source === 'project' && (
              <nav className="mpi-breadcrumbs" aria-label="Folder path">
                <button
                  type="button"
                  className={`mpi-crumb${folder === 'all' ? ' is-current' : ''}`}
                  onClick={() => setFolder('all')}
                >
                  All assets
                </button>
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1;
                  return (
                    <React.Fragment key={crumb.path}>
                      <ChevronRight size={13} strokeWidth={1.7} className="mpi-crumb__sep" aria-hidden="true" />
                      <button
                        type="button"
                        className={`mpi-crumb${isLast ? ' is-current' : ''}`}
                        title={crumb.path}
                        onClick={() => setFolder(crumb.path)}
                      >
                        {crumb.label}
                      </button>
                    </React.Fragment>
                  );
                })}
                <span className="mpi-crumb__count">{projectItems.length} shown</span>
              </nav>
            )}

            <div className={source === 'project' ? 'mpi-body mpi-body--nested' : ''}>
              {activeError ? (
                <div className="mpi-empty">
                  <p className="mpi-empty__text">{activeError}</p>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      source === 'cloudinary'
                        ? loadCloudinary()
                        : loadProjectAssets({ explicitRefresh: true })
                    }
                  >
                    Retry
                  </Button>
                </div>
              ) : activeLoading && activeItems.length === 0 ? (
                <div className="mpi-grid" aria-busy="true" aria-label="Loading images">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="mpi-tile mpi-tile--skel" aria-hidden="true">
                      <div className="sn-skel mpi-tile__skel-img" />
                      <div className="sn-skel mpi-tile__skel-line" />
                    </div>
                  ))}
                </div>
              ) : activeItems.length === 0 ? (
                <div className="mpi-empty">
                  <ImageIcon size={24} strokeWidth={1.5} aria-hidden="true" />
                  <p className="mpi-empty__text">
                    {search || folder !== 'all'
                      ? 'No matching images found.'
                      : source === 'cloudinary'
                        ? 'No uploaded images found in Cloudinary yet.'
                        : 'No project images found in allowlisted folders.'}
                  </p>
                </div>
              ) : source === 'cloudinary' ? (
                <>
                  <div className="mpi-grid">
                    {cloudItems.map((item) => {
                      const url = item.secure_url || item.url;
                      const isSelected = selectedUrl === url;
                      const name = getCleanPublicIdName(item.public_id);
                      const metaParts = [
                        item.folder,
                        item.width && item.height ? `${item.width}×${item.height}` : '',
                        formatFileSize(item.bytes),
                      ].filter(Boolean);
                      return (
                        <button
                          key={item.asset_id || item.public_id || url}
                          type="button"
                          className={`mpi-tile${isSelected ? ' is-selected' : ''}`}
                          onClick={() => {
                            setSelectedUrl(url);
                            setSelectedMeta({
                              name,
                              sourceLabel: 'Cloudinary',
                              previewUrl: url,
                            });
                          }}
                        >
                          <div className="mpi-thumb">
                            <PickerThumb src={url} alt={name} />
                            {isSelected && (
                              <span className="mpi-thumb__check" aria-hidden="true">
                                <Check size={13} strokeWidth={2.5} />
                              </span>
                            )}
                          </div>
                          <div className="mpi-tile__meta">
                            <span className="mpi-tile__name" title={item.public_id}>
                              {name}
                            </span>
                            <span className="mpi-tile__sub" title={metaParts.join(' · ')}>
                              {metaParts.join(' · ')}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {cloudCursor && (
                    <div className="mpi-load-more">
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={cloudLoadingMore}
                        onClick={() => loadCloudinary({ cursor: cloudCursor, append: true })}
                      >
                        Load more
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="mpi-groups">
                  {groupedProjectAssets.map(([groupName, groupItems]) => (
                    <section key={groupName} className="mpi-group">
                      <div className="mpi-group__head">
                        <button
                          type="button"
                          className="mpi-group__title mpi-group__title--btn"
                          title={groupName}
                          onClick={() => setFolder(groupName)}
                        >
                          {groupName}
                        </button>
                        <span className="mpi-group__count">{groupItems.length}</span>
                      </div>
                      <div className="mpi-grid">
                        {groupItems.map((item) => {
                          const isSelected = selectedUrl === item.url;
                          const displayFilename = item.filename || item.name;
                          return (
                            <button
                              key={item.id || item.url}
                              type="button"
                              className={`mpi-tile${isSelected ? ' is-selected' : ''}`}
                              onClick={() => {
                                setManualError('');
                                setSelectedUrl(item.url);
                                setSelectedMeta({
                                  name: displayFilename,
                                  assetId: item.assetId || '',
                                  version: item.version || '',
                                  sourceLabel:
                                    item.sourceType === 'src_asset'
                                      ? 'Project asset'
                                      : 'Public asset',
                                  previewUrl:
                                    item.previewUrl ||
                                    resolveAdminPreviewUrl(item.displayUrl || item.url, customerOrigin),
                                });
                              }}
                            >
                              <div className="mpi-thumb">
                                <PickerThumb
                                  src={
                                    item.previewUrl ||
                                    resolveAdminPreviewUrl(item.url, customerOrigin)
                                  }
                                  alt={displayFilename}
                                />
                                {isSelected && (
                                  <span className="mpi-thumb__check" aria-hidden="true">
                                    <Check size={13} strokeWidth={2.5} />
                                  </span>
                                )}
                              </div>
                              <div className="mpi-tile__meta">
                                <span className="mpi-tile__name" title={displayFilename}>
                                  {displayFilename}
                                </span>
                                <span className="mpi-tile__sub" title={item.url}>
                                  {item.extension?.toUpperCase()} · {formatFileSize(item.sizeBytes)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="mpi-footer">
          <div className="mpi-selected">
            {selectedUrl ? (
              <>
                <div className="mpi-selected__thumb">
                  <PickerThumb src={selectedPreviewSrc} alt="" />
                </div>
                <div className="mpi-selected__info">
                  <span className="mpi-selected__label">
                    {selectedMeta?.sourceLabel ||
                      (selectedUrl.startsWith('http') ? 'Cloudinary' : 'Project asset')}
                  </span>
                  <span className="mpi-selected__url mono" title={selectedUrl}>
                    {selectedUrl}
                  </span>
                </div>
              </>
            ) : (
              <span className="mpi-selected__placeholder">Select an image to preview and use.</span>
            )}
          </div>
          <div className="mpi-footer__actions">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!selectedUrl} onClick={handleConfirm}>
              Use image
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};

export default MultiSourceImagePickerModal;
