# Signed SQL file downloads

SQLWebAPI files remain in `crm.objects`. The CRM keeps durable references such
as `/crmapi/objects/attachments?object_path=…` in records, but never requests
those addresses anonymously. Only `sqlwebapi/App.tsx` opts into signing by
providing `sqlWebApiFileUrlResolver` through `FileUrlContext`. Importing the
SQLWebAPI data provider does not register global behavior. Supabase and FakeRest
keep their native URLs, link clicks, referrer policies and export fetches.
Shared UI components contain optional integration hooks, with native passthrough
outside that SQLWebAPI app tree.

## API contract

`POST /{service}/files/download-urls` requires the existing bearer JWT with a
`tenant` claim and a matching `service` claim. The body is `{ "files": [{ "bucketId": "attachments",
"objectPath": "…" }] }`, with up to 100 references. The response has a `files`
array with `bucketId`, `objectPath`, `url` and `expiresAt`. Missing and other-tenant
files both return `url: null`, without breaking the rest of the batch.

The returned address points to `GET /{service}/files/content?token=…` and requires
no additional JWT. The signed capability restricts access to one service,
tenant, bucket and object until expiry. Both routes also support `/swa/`.
The optional `filename` parameter controls the suggested save name only.

The legacy generic `GET /{service}/objects/{bucket}` returns HTTP 410 in the
updated API, even before SQL changes are deployed. The SQL procedure
`crmapi.objects_get` is also tenant-scoped as defense in depth.

## Configuration and rollout

See `docs/signed-files.md` in the UpTextAPI repository for server configuration.
The defaults are a five-minute lifetime, capped by the caller's JWT expiry, and
a signing key derived from the existing JWT secret. All API replicas must use
the same signing configuration. An explicit signing key can be supplied.

Deploy the API and CRM together. Users with JWTs that lack a `service` claim
must sign in again. During rollout, note that older CRM clients request unsigned file URLs
and will stop displaying private files after the API upgrade. Roll out the
updated SQL procedures through the database-project deployment process.
`crmapi.file_download_lookup` and `crmapi.file_download_content` must be deployed
before starting the updated API. They retain the existing EXECUTE-only database
permission model; the API account must not need direct SELECT on `crm.objects`.
No file or metadata migration is required. The legacy-route guard still closes
the old route independently of the SQL deployment.

## Client behavior

- Images, avatars, logos, attachment previews and file links resolve private
  references only when needed. External URLs, data URLs and blob previews keep
  their existing behavior.
- Signing requests are batched and deduplicated. The in-memory cache is separated
  by authentication session and is cleared when authentication changes.
- Mounted images renew before expiry and on window focus. Document clicks obtain
  a fresh address, including after a background tab has been suspended.
- Exports and the image editor resolve the address at the time of use.
- Signed addresses never enter CRM records or the persisted React Query cache.
- Failed authorization never falls back to an anonymous download.
- Uploaded branding files require authentication. Use bundled/public assets for
  branding that must appear before login; tenant-private files remain private.

Binary uploads now use the authenticated `POST /{service}/files` endpoint.
The browser reads local files into binary bytes before sending, separating
file-read delays from network uploads. For iCloud or other file-provider paths,
make the file available locally before uploading; a visible filename does not
guarantee that Chrome can immediately read its bytes. File reads time out after
30 seconds and requests after 120 seconds; failures retain the note draft and
attachment for retry. No automatic upload retries are performed.
With no configured filesystem root, file bytes remain in SQL Server. With an
existing root configured, new bytes are stored on disk and SQL keeps metadata.
New filesystem files use `<service>/<tenant-name>/<bucket>/<document-id>.<extension>`;
existing hashed files remain accessible in place. Tenant names are read-only;
`display_name` remains editable. The default upload limit is 100 MiB.
Signed URLs and durable CRM references are unchanged for both modes. See
`docs/filesystem-storage.md` in UpTextAPI and `FILESYSTEM_STORAGE.md` in
UpCrmCompose for configuration, rollout, limitations and the optional mount.

## Database permission regression check

Run `sqlwebapi/tests/file_download_execute_only.sql` as an administrator against
a local/test database containing at least one file, with SQLCMD variable
`ServiceUserName` set to the API database user. It verifies that lookup and
download work without table SELECT permission and that another tenant cannot
retrieve the same metadata or bytes. It changes neither data nor permissions.

Legacy HTTP file references on the same API hostname are recognized when the
configured API has moved to HTTPS (standard ports only). Only their bucket and
object ID are extracted; signing requests and downloads use the configured HTTPS
API. Other hosts, ports and services are not treated as this API's file references.
