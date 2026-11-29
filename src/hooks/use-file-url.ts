import { useEffect, useState } from "react";
import { useFileUrlResolver, type ResolvedFileUrl } from "@/lib/file-urls";

/** Signed URLs stay in memory, never in records or the persisted query cache. */
export const useFileUrl = (source?: string | null) => {
  const configuredResolver = useFileUrlResolver();
  const resolver =
    source && configuredResolver?.matches(source)
      ? configuredResolver
      : undefined;
  const scope = resolver?.scope();
  const [resolved, setResolved] = useState<
    (ResolvedFileUrl & { source: string; scope?: string }) | undefined
  >();

  useEffect(() => {
    if (!source || !resolver) return;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      clearTimeout(timer);
      try {
        const result = await resolver.resolve(source);
        if (disposed) return;
        setResolved({ ...result, source, scope });
        const remaining = result.expiresAt - Date.now();
        timer = setTimeout(
          refresh,
          Math.max(1000, remaining - Math.min(30_000, remaining / 2)),
        );
      } catch {
        if (disposed) return;
        setResolved(undefined);
        // Retry after connectivity/authentication recovers, without falling
        // back to an anonymous URL or repeatedly retrying a failed image.
        timer = setTimeout(refresh, 30_000);
      }
    };
    const onFocus = () => void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const onAuthChanged = () => {
      setResolved(undefined);
      void refresh();
    };
    const unsubscribe = resolver.subscribe?.(onAuthChanged);
    void refresh();
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      disposed = true;
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe?.();
    };
  }, [source, resolver, scope]);

  if (!resolver) return source ?? undefined;
  return resolved &&
    resolved.source === source &&
    resolved.scope === scope &&
    resolved.expiresAt > Date.now()
    ? resolved.url
    : undefined;
};
