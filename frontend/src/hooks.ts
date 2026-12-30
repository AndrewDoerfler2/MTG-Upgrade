import { useCallback, useEffect, useRef, useState } from "react";

export type ResourceState<T> =
  | { status: "loading"; data: undefined; error: undefined; reload: () => void }
  | { status: "ready"; data: T; error: undefined; reload: () => void }
  | { status: "error"; data: undefined; error: unknown; reload: () => void };

type Settled<T> =
  | { version: number; deps: readonly unknown[]; ok: true; data: T }
  | { version: number; deps: readonly unknown[]; ok: false; error: unknown };

function sameDeps(a: readonly unknown[], b: readonly unknown[]): boolean {
  return a.length === b.length && a.every((value, i) => Object.is(value, b[i]));
}

/**
 * Loads a resource whenever the deps change. Stale responses are aborted and ignored, so a
 * fast navigation never shows the wrong data. `reload` re-runs the loader with the same deps.
 */
export function useResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  deps: readonly unknown[]
): ResourceState<T> {
  const [version, setVersion] = useState(0);
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const loaderRef = useRef(load);
  loaderRef.current = load;

  useEffect(() => {
    const controller = new AbortController();
    loaderRef.current(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setSettled({ version, deps, ok: true, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setSettled({ version, deps, ok: false, error });
      });
    return () => controller.abort();
    // The deps array is passed in by callers, so it is compared by content below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  const current = settled && settled.version === version && sameDeps(settled.deps, deps) ? settled : null;
  if (!current) return { status: "loading", data: undefined, error: undefined, reload };
  if (current.ok) return { status: "ready", data: current.data, error: undefined, reload };
  return { status: "error", data: undefined, error: current.error, reload };
}

export function usePrefersReducedMotion(): boolean {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(query).matches
      : false
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

/** Runs an async mutation, tracking which action is busy and the last error message. */
export function useBusyAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (key: string, fn: () => Promise<void>, failure: string) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : failure);
    } finally {
      setBusy(null);
    }
  }, []);

  return { busy, error, run, setError };
}
