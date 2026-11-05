import { useState, useEffect, useCallback } from 'react';
import { api } from '../../shared/lib/api';

/** Dispatches a global event across the application to trigger real-time data revalidation. */
export function triggerSync() {
  window.dispatchEvent(new CustomEvent('unbrekt:sync'));
}

/** Reusable data hook managing loading, error state, and real-time synchronized data revalidation. */
export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(!!path);

  const load = useCallback(() => {
    if (!path) return;
    setLoading(true);
    setError('');
    api<T>(path)
      .then((res) => setData(res))
      .catch((err: Error) => setError(err.message || 'Failed to load data.'))
      .finally(() => setLoading(false));
  }, [path]);

  useEffect(() => {
    load();

    const handleSync = () => {
      load();
    };

    window.addEventListener('unbrekt:sync', handleSync);
    return () => {
      window.removeEventListener('unbrekt:sync', handleSync);
    };
  }, [load]);

  return { data, error, loading, reload: load, setData };
}
