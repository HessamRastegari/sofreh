import { useCallback, useEffect, useRef, useState } from 'react';

/** Subscribe to a Server-Sent Events endpoint; calls onEvent for each message. Auto-reconnects. */
export function useEventStream(url: string | null, onEvent: (e: { type: string; orderId?: string }) => void): 'live' | 'connecting' {
  const [state, setState] = useState<'live' | 'connecting'>('connecting');
  const cb = useRef(onEvent);
  cb.current = onEvent;
  useEffect(() => {
    if (!url) return;
    const es = new EventSource(url, { withCredentials: true });
    es.onopen = () => setState('live');
    es.onerror = () => setState('connecting');
    es.onmessage = (m) => {
      try { cb.current(JSON.parse(m.data)); } catch { /* ignore */ }
    };
    return () => es.close();
  }, [url]);
  return state;
}

/** Load data with loading/error state; `reload` refetches without flashing a skeleton. */
export function useLoader<T>(load: (signal: AbortSignal) => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(true);
  const loadRef = useRef(load);
  loadRef.current = load;
  const ctrl = useRef<AbortController | null>(null);

  const reload = useCallback(async () => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    try {
      const d = await loadRef.current(c.signal);
      if (!c.signal.aborted) { setData(d); setError(null); }
    } catch (e) {
      if ((e as Error).name !== 'AbortError' && !c.signal.aborted) setError(e as Error);
    } finally {
      if (!c.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload();
    return () => ctrl.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, setData, error, loading, reload };
}

/** Re-render every `ms` so relative times and timers stay fresh. */
export function useNow(ms = 15000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Debounce a burst of realtime events into one refetch. */
export function useDebounced(fn: () => void, ms = 150): () => void {
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const f = useRef(fn);
  f.current = fn;
  return useCallback(() => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => f.current(), ms);
  }, [ms]);
}
