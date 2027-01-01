/**
 * Pure loading/skeleton state resolver shared across Customer, Provider, and UI tests.
 * Keeps stale content visible during background refresh and never replaces
 * errors or empty states with indefinite skeletons.
 */
export const resolveSkeletonState = ({
  loading = false,
  hasData = false,
  error = null,
} = {}) => {
  const isLoading = Boolean(loading);
  const dataPresent = Boolean(hasData);
  const hasError = Boolean(error);

  if (hasError && !dataPresent && !isLoading) {
    return { mode: 'error', refreshing: false };
  }
  if (hasError && !dataPresent) {
    return { mode: 'error', refreshing: false };
  }
  if (dataPresent) {
    return { mode: 'ready', refreshing: isLoading };
  }
  if (isLoading) {
    return { mode: 'skeleton', refreshing: false };
  }
  return { mode: 'empty', refreshing: false };
};

/**
 * Returns aria-busy/aria-label strictly while a region is actively loading.
 */
export const getSkeletonAriaProps = (loading, label = 'Loading') => {
  if (!loading) return {};
  return {
    'aria-busy': 'true',
    ...(label ? { 'aria-label': label } : {}),
  };
};
