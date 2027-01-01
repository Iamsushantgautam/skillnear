import React, { useState, useSyncExternalStore } from 'react';
import {
  getItemImagePolicy,
  getServiceImageCandidates,
  resolvePreferredServiceImage,
  subscribeItemImagePolicy,
} from '../../utils/serviceImages';

const getPolicySnapshot = () => getItemImagePolicy().join(',');

/**
 * Single reusable image renderer for every SkillNear service/sub-service/variant item card.
 *
 * - Reads the centralized item image policy from `client/src/utils/serviceImages.js`.
 * - Automatically falls back across valid item candidates on load error, then renders nothing.
 * - Never renders placeholders, initials, broken icons, or parent/category covers.
 * - Changing policy in `serviceImages.js` immediately updates every mounted instance.
 */
const ServiceItemImage = ({
  item = null,
  alt = '',
  className = '',
  width,
  height,
  loading = 'lazy',
  style,
  render = null,
  renderEmpty = null,
}) => {
  const policyKey = useSyncExternalStore(
    subscribeItemImagePolicy,
    getPolicySnapshot,
    getPolicySnapshot
  );
  const activePolicy = policyKey ? policyKey.split(',') : [];
  const candidateKey = `${policyKey}|${getServiceImageCandidates(item, activePolicy).join('|')}`;
  const [failureState, setFailureState] = useState({ key: '', urls: [] });
  const failedUrls = failureState.key === candidateKey ? failureState.urls : [];

  const src = resolvePreferredServiceImage(item, failedUrls, activePolicy);

  if (!src) {
    return typeof renderEmpty === 'function' ? renderEmpty() : null;
  }

  const handleError = () => {
    setFailureState((prev) => {
      const currentUrls = prev.key === candidateKey ? prev.urls : [];
      if (currentUrls.includes(src)) return prev;
      return { key: candidateKey, urls: [...currentUrls, src] };
    });
  };

  const imgNode = (
    <img
      src={src}
      alt={alt}
      width={width}
      height={height}
      loading={loading}
      className={className}
      style={style}
      onError={handleError}
    />
  );

  return typeof render === 'function' ? render(imgNode, src) : imgNode;
};

export default ServiceItemImage;
