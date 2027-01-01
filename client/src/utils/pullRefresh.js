import { useEffect, useRef } from 'react';

const refreshHandlers = new Set();

export const registerPullRefreshHandler = (handler) => {
  if (typeof handler !== 'function') return () => {};
  refreshHandlers.add(handler);
  return () => {
    refreshHandlers.delete(handler);
  };
};

export const usePullRefreshHandler = (handler) => {
  const handlerRef = useRef(handler);
  useEffect(() => {
    handlerRef.current = handler;
  }, [handler]);

  useEffect(() => {
    return registerPullRefreshHandler(() => handlerRef.current?.());
  }, []);
};

export const runPullRefreshHandlers = async ({ extraTasks = [], timeoutMs = 10000 } = {}) => {
  const tasks = [
    ...Array.from(refreshHandlers).map((fn) => {
      try {
        return Promise.resolve(fn());
      } catch (err) {
        return Promise.reject(err);
      }
    }),
    ...extraTasks.map((fn) => {
      try {
        return Promise.resolve(fn());
      } catch (err) {
        return Promise.reject(err);
      }
    }),
  ];

  if (tasks.length === 0) return;

  let timerId;
  const timeoutPromise = new Promise((resolve) => {
    timerId = setTimeout(resolve, timeoutMs);
  });

  try {
    await Promise.race([Promise.allSettled(tasks), timeoutPromise]);
  } finally {
    clearTimeout(timerId);
  }
};
