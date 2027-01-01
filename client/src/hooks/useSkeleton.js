import { createContext, useContext } from 'react';

export const SkeletonContext = createContext(false);

export const useSkeleton = (override) => {
  const ctxLoading = useContext(SkeletonContext);
  return override === undefined ? ctxLoading : Boolean(override);
};
