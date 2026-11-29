import { HttpError } from "ra-core";
import type { FileUrlResolver, ResolvedFileUrl } from "@/lib/file-urls";
import { buildSqlWebApiUrl, getSqlWebApiBaseUrl } from "./runtimeConfig";
import { ensureValidStoredAuth, getStoredAuth, isTokenExpired } from "./token";

type Reference = { bucketId: string; objectPath: string };

/** Only send credentials to the configured API, never to an imported file host. */
export const getSqlFileReference = (src: string): Reference | undefined => {
  const base = getSqlWebApiBaseUrl();
  if (!base || src.startsWith("data:") || src.startsWith("blob:")) return;
  try {
    const url = new URL(src, window.location.origin);
    const api = new URL(base);
    // Older records can retain HTTP references after the API moves to HTTPS.
    // Extract their logical identity only; never fetch that URL or send it a JWT.
    // Restrict the upgrade to the same hostname and standard ports.
    const legacyHttpReference =
      api.protocol === "https:" &&
      url.protocol === "http:" &&
      url.hostname === api.hostname &&
      !url.port &&
      !api.port;
    if (url.origin !== api.origin && !legacyHttpReference) return;
    const prefix = `${api.pathname}/objects/`;
    if (!url.pathname.startsWith(prefix)) return;
    const bucketId = decodeURIComponent(url.pathname.slice(prefix.length));
    const objectPath = url.searchParams.get("object_path");
    if (bucketId && !bucketId.includes("/") && objectPath)
      return { bucketId, objectPath };
  } catch {
    // External/invalid references retain the other providers' normal behavior.
  }
};

type Pending = {
  scope: string;
  reference: Reference;
  resolve: (value: ResolvedFileUrl) => void;
  reject: (reason: unknown) => void;
};
let previousToken: string | undefined;
let previousBase: string | null;
let scopeId = 0;
const cached = new Map<string, ResolvedFileUrl>();
const pending = new Map<string, Promise<ResolvedFileUrl>>();
let queued: Pending[] = [];
let scheduled = false;

const scope = () => {
  const storedToken = getStoredAuth()?.token as string | undefined;
  const token = isTokenExpired(storedToken) ? undefined : storedToken;
  const base = getSqlWebApiBaseUrl();
  if (previousToken !== token || previousBase !== base) {
    previousBase = base;
    previousToken = token;
    scopeId++;
    cached.clear();
    pending.clear();
  }
  // No credentials in query keys, DOM attributes or persistent caches.
  return String(scopeId);
};

const flush = async () => {
  const waiting = queued;
  queued = [];
  scheduled = false;
  const auth = ensureValidStoredAuth();
  const token = auth?.token;
  const requestScope = scope();
  const batch = waiting.filter((item) => item.scope === requestScope);
  waiting
    .filter((item) => item.scope !== requestScope)
    .forEach((item) =>
      item.reject(new HttpError("Authentication changed", 401)),
    );
  const endpoint = buildSqlWebApiUrl("files/download-urls");
  try {
    if (!token || !endpoint)
      throw new HttpError("Authentication required", 401);
    // API batches are bounded. Large lists are split without sending file bytes.
    for (let offset = 0; offset < batch.length; offset += 100) {
      const chunk = batch.slice(offset, offset + 100);
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ files: chunk.map((item) => item.reference) }),
        cache: "no-store",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok)
        throw new HttpError(
          "Could not authorize file download",
          response.status,
        );
      const result = await response.json();
      if (requestScope !== scope())
        throw new HttpError("Authentication changed", 401);
      for (const item of chunk) {
        const signed = result.files?.find(
          (file: Reference) =>
            file.bucketId === item.reference.bucketId &&
            file.objectPath === item.reference.objectPath,
        );
        const expiresAt = Date.parse(signed?.expiresAt);
        if (
          !signed?.url ||
          !Number.isFinite(expiresAt) ||
          expiresAt <= Date.now()
        ) {
          item.reject(new HttpError("File not found", 404));
          continue;
        }
        const url = new URL(signed.url, endpoint);
        if (url.origin !== new URL(endpoint).origin)
          throw new Error("Invalid file download origin");
        item.resolve({ url: url.toString(), expiresAt });
      }
    }
  } catch (error) {
    batch.forEach((item) => item.reject(error));
  }
};

export const sqlWebApiFileUrlResolver: FileUrlResolver = {
  matches: (src) => !!getSqlFileReference(src),
  scope,
  subscribe: (listener) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === "auth" || event.key === null) listener();
    };
    window.addEventListener("auth-changed", listener);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener("auth-changed", listener);
      window.removeEventListener("storage", onStorage);
    };
  },
  resolve: async (src, force = false) => {
    const reference = getSqlFileReference(src);
    if (!reference) throw new Error("Invalid SQL file reference");
    const currentScope = scope();
    const key = JSON.stringify([
      currentScope,
      reference.bucketId,
      reference.objectPath,
    ]);
    const existing = cached.get(key);
    if (!force && existing && existing.expiresAt > Date.now() + 30_000)
      return existing;
    const inFlight = pending.get(key);
    if (inFlight) return inFlight;
    const request = new Promise<ResolvedFileUrl>((resolve, reject) => {
      queued.push({ reference, scope: currentScope, resolve, reject });
      if (!scheduled) {
        scheduled = true;
        queueMicrotask(() => void flush());
      }
    })
      .then((result) => {
        if (scope() === currentScope) cached.set(key, result);
        return result;
      })
      .finally(() => pending.delete(key));
    pending.set(key, request);
    return request;
  },
};
