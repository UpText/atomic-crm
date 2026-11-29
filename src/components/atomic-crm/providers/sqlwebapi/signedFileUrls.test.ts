import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveFileUrl as resolveWithProvider } from "@/lib/file-urls";
import { sqlWebApiFileUrlResolver } from "./signedFileUrls";
const resolveFileUrl = (src: string, force = false) =>
  resolveWithProvider(src, sqlWebApiFileUrlResolver, force);

const token = (tenant: string) =>
  `header.${btoa(JSON.stringify({ tenant, exp: Math.floor(Date.now() / 1000) + 3600 }))}.signature`;
const reference = (path: string) =>
  `http://localhost:8081/crmapi/objects/attachments?object_path=${path}`;
const signedResponse = (
  files: Array<{ bucketId: string; objectPath: string }>,
  expiresAt = Date.now() + 300_000,
) => ({
  files: files.map((file) => ({
    ...file,
    url: `/crmapi/files/content?token=signed-${file.objectPath}`,
    expiresAt: new Date(expiresAt).toISOString(),
  })),
});

describe("SQL file capabilities", () => {
  beforeEach(() => {
    vi.stubGlobal("__APP_CONFIG__", {
      VITE_SQLWEBAPI_URL: "http://localhost:8081",
      VITE_SQLWEBAPI_SERVICE: "crmapi",
    });
    localStorage.setItem(
      "auth",
      JSON.stringify({ token: token(crypto.randomUUID()) }),
    );
  });
  afterEach(() => {
    localStorage.removeItem("auth");
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("batches files, sends JWT only to the signer, and retains persistent references", async () => {
    const fetchMock = vi.fn(async (_url, options) =>
      Response.json(signedResponse(JSON.parse(options.body).files)),
    );
    vi.stubGlobal("fetch", fetchMock);
    const sources = [reference("first"), reference("second")];
    const result = await Promise.all(sources.map((src) => resolveFileUrl(src)));
    expect(result).toEqual([
      "http://localhost:8081/crmapi/files/content?token=signed-first",
      "http://localhost:8081/crmapi/files/content?token=signed-second",
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://localhost:8081/crmapi/files/download-urls",
    );
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe(
      `Bearer ${JSON.parse(localStorage.getItem("auth")!).token}`,
    );
    expect(sources[0]).toBe(reference("first"));
    await resolveFileUrl(sources[0]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("refreshes near expiry and forces a new address on document click", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async (_url, options) =>
      Response.json(signedResponse(JSON.parse(options.body).files)),
    );
    vi.stubGlobal("fetch", fetchMock);
    await resolveFileUrl(reference("refresh"));
    vi.setSystemTime(Date.now() + 275_000);
    await resolveFileUrl(reference("refresh"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await resolveFileUrl(reference("refresh"), true);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never reuses cached capabilities after changing tenants", async () => {
    const fetchMock = vi.fn(async (_url, options) =>
      Response.json(signedResponse(JSON.parse(options.body).files)),
    );
    vi.stubGlobal("fetch", fetchMock);
    await resolveFileUrl(reference("shared-path"));
    localStorage.setItem(
      "auth",
      JSON.stringify({ token: token("new-tenant") }),
    );
    await resolveFileUrl(reference("shared-path"));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not fall back to anonymous download when signing fails", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json({}, { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveFileUrl(reference("forbidden"))).rejects.toMatchObject({
      status: 403,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("handles a missing attachment without failing the other files in its batch", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          files: [
            ...signedResponse([
              { bucketId: "attachments", objectPath: "available" },
            ]).files,
            {
              bucketId: "attachments",
              objectPath: "missing",
              url: null,
              expiresAt: null,
            },
          ],
        }),
      ),
    );
    const [available, missing] = await Promise.allSettled([
      resolveFileUrl(reference("available")),
      resolveFileUrl(reference("missing")),
    ]);
    expect(available.status).toBe("fulfilled");
    expect(missing.status).toBe("rejected");
  });

  it.each(["http://api.uptext.com", "http://api.uptext.com:80"])(
    "signs legacy HTTP references through the configured HTTPS API (%s)",
    async (legacyOrigin) => {
      vi.stubGlobal("__APP_CONFIG__", {
        VITE_SQLWEBAPI_URL: "https://api.uptext.com",
        VITE_SQLWEBAPI_SERVICE: "crmapi",
      });
      const fetchMock = vi.fn(async (_url, options) =>
        Response.json(signedResponse(JSON.parse(options.body).files)),
      );
      vi.stubGlobal("fetch", fetchMock);
      const source = `${legacyOrigin}/crmapi/objects/attachments?object_path=company-logos%2Fexisting`;
      const signed = await resolveFileUrl(source);
      expect(signed).toBe(
        "https://api.uptext.com/crmapi/files/content?token=signed-company-logos/existing",
      );
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(fetchMock.mock.calls[0][0]).toBe(
        "https://api.uptext.com/crmapi/files/download-urls",
      );
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).files).toEqual([
        { bucketId: "attachments", objectPath: "company-logos/existing" },
      ]);
    },
  );

  it.each([
    "http://other.uptext.com/crmapi/objects/attachments?object_path=private",
    "http://api.uptext.com:8080/crmapi/objects/attachments?object_path=private",
    "http://api.uptext.com/other/objects/attachments?object_path=private",
    "https://api.uptext.com.evil.example/crmapi/objects/attachments?object_path=private",
  ])(
    "does not treat a different host, port or service as a legacy API reference (%s)",
    async (source) => {
      vi.stubGlobal("__APP_CONFIG__", {
        VITE_SQLWEBAPI_URL: "https://api.uptext.com",
        VITE_SQLWEBAPI_SERVICE: "crmapi",
      });
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);
      expect(await resolveFileUrl(source)).toBe(source);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("does not send credentials for external, data or blob images", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    for (const source of [
      "https://example.com/picture.png",
      "data:image/png;base64,AA",
      "blob:preview",
    ]) {
      expect(await resolveFileUrl(source)).toBe(source);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses signing without authentication", async () => {
    localStorage.removeItem("auth");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(resolveFileUrl(reference("private"))).rejects.toMatchObject({
      status: 401,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("splits large pages into bounded batches", async () => {
    const fetchMock = vi.fn(async (_url, options) =>
      Response.json(signedResponse(JSON.parse(options.body).files)),
    );
    vi.stubGlobal("fetch", fetchMock);
    await Promise.all(
      Array.from({ length: 105 }, (_, index) =>
        resolveFileUrl(reference(`large-${index}`)),
      ),
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).files).toHaveLength(100);
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).files).toHaveLength(5);
  });
});
