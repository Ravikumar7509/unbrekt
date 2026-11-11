import { useState, useEffect, useCallback, useRef } from 'react';
import { api, ApiError } from '../../shared/lib/api';

const inflightGetRequests = new Map<string, Promise<unknown>>();

/** Dispatches a global event across the application to trigger real-time data revalidation. */
export function triggerSync() {
  inflightGetRequests.clear();
  window.dispatchEvent(new CustomEvent('unbrekt:sync'));
}

/** Reusable data hook managing loading, error state, HTTP status, and deduplicated revalidation. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string>('');
  const [errorStatus, setErrorStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(!!path);
  const seqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const load = useCallback(
    async (forceFresh = false) => {
      await Promise.resolve();
      if (!mountedRef.current) return;

      if (!path) {
        setLoading(false);
        return;
      }

      const seq = ++seqRef.current;
      setLoading(true);
      setError('');
      setErrorStatus(null);

      let pending = !forceFresh
        ? (inflightGetRequests.get(path) as Promise<T> | undefined)
        : undefined;

      if (!pending) {
        const req = api<T>(path).finally(() => {
          if (inflightGetRequests.get(path) === req) {
            inflightGetRequests.delete(path);
          }
        });
        inflightGetRequests.set(path, req);
        pending = req;
      }

      try {
        const res = await pending;
        if (mountedRef.current && seq === seqRef.current) {
          setData(res);
        }
      } catch (err: unknown) {
        if (mountedRef.current && seq === seqRef.current) {
          setError(err instanceof Error ? err.message : 'Failed to load data.');
          setErrorStatus(err instanceof ApiError ? err.status : null);
        }
      } finally {
        if (mountedRef.current && seq === seqRef.current) {
          setLoading(false);
        }
      }
    },
    [path]
  );

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) {
        void load(false);
      }
    });

    const handleSync = () => {
      void load(false);
    };

    window.addEventListener('unbrekt:sync', handleSync);
    return () => {
      cancelled = true;
      window.removeEventListener('unbrekt:sync', handleSync);
    };
  }, [load]);

  const reload = useCallback(() => load(true), [load]);

  return { data, error, errorStatus, loading, reload, setData };
}
