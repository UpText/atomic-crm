-- Run as an administrator in a LOCAL/TEST database with at least one tenant:
-- sqlcmd ... -v ServiceUserName=upservice -i file_storage_modes.sql
-- Test rows are rolled back. No permission changes are made.
SET NOCOUNT ON;
SET XACT_ABORT ON;
DECLARE @service_user SYSNAME = N'$(ServiceUserName)';
DECLARE @tenant NVARCHAR(255) = (SELECT TOP (1) name FROM crm.tenants ORDER BY name);
IF @tenant IS NULL THROW 51000, 'A test tenant is required.', 1;
DECLARE @other NVARCHAR(255) = N'file-test-' + CONVERT(NVARCHAR(36), NEWID());
DECLARE @sql_path NVARCHAR(1024) = REPLACE(CONVERT(NVARCHAR(36), NEWID()), '-', '');
DECLARE @fs_path NVARCHAR(1024) = REPLACE(CONVERT(NVARCHAR(36), NEWID()), '-', '');
DECLARE @bytes VARBINARY(MAX) = 0x010203;
DECLARE @hash CHAR(64) = LOWER(CONVERT(CHAR(64), HASHBYTES('SHA2_256', @bytes), 2));
DECLARE @content TABLE (content_type NVARCHAR(255), data VARBINARY(MAX), storage_kind VARCHAR(16), storage_key NVARCHAR(1024), bytes_length BIGINT);
DECLARE @found TABLE (bucket_id NVARCHAR(128), object_path NVARCHAR(1024));
DECLARE @refs NVARCHAR(MAX) = (SELECT N'attachments' AS BucketId, @fs_path AS ObjectPath FOR JSON PATH);
BEGIN TRANSACTION;
EXECUTE AS USER = @service_user;
IF HAS_PERMS_BY_NAME(N'crm.objects', N'OBJECT', N'SELECT') <> 0
    THROW 51001, 'The API account must remain execute-only.', 1;
EXEC crmapi.file_upload_create @auth_tenant = @tenant, @bucket_id = N'attachments', @object_path = @sql_path,
    @content_type = N'application/octet-stream', @bytes_length = 3, @sha256_hex = @hash, @data = @bytes;
EXEC crmapi.file_upload_create @auth_tenant = @tenant, @bucket_id = N'attachments', @object_path = @fs_path,
    @content_type = N'application/octet-stream', @bytes_length = 3, @sha256_hex = @hash,
    @storage_kind = 'filesystem', @storage_key = N'test-storage-key';
INSERT INTO @content EXEC crmapi.file_download_content @auth_tenant = @tenant, @bucket_id = N'attachments', @object_path = @sql_path;
IF NOT EXISTS (SELECT 1 FROM @content WHERE data = @bytes AND storage_kind = 'sql' AND storage_key IS NULL)
    THROW 51002, 'SQL bytes were not stored correctly.', 1;
DELETE FROM @content;
INSERT INTO @content EXEC crmapi.file_download_content @auth_tenant = @tenant, @bucket_id = N'attachments', @object_path = @fs_path;
IF NOT EXISTS (SELECT 1 FROM @content WHERE data IS NULL AND storage_kind = 'filesystem' AND storage_key = N'test-storage-key' AND bytes_length = 3)
    THROW 51003, 'Filesystem metadata unexpectedly contains SQL binary content.', 1;
DELETE FROM @content;
INSERT INTO @content EXEC crmapi.file_download_content @auth_tenant = @other, @bucket_id = N'attachments', @object_path = @fs_path;
IF EXISTS (SELECT 1 FROM @content) THROW 51004, 'Cross-tenant content leaked.', 1;
INSERT INTO @found EXEC crmapi.file_download_lookup @auth_tenant = @tenant, @files = @refs;
IF (SELECT COUNT(*) FROM @found) <> 1 THROW 51005, 'Filesystem lookup failed.', 1;
DELETE FROM @found;
INSERT INTO @found EXEC crmapi.file_download_lookup @auth_tenant = @other, @files = @refs;
IF EXISTS (SELECT 1 FROM @found) THROW 51006, 'Cross-tenant metadata leaked.', 1;
REVERT;
ROLLBACK TRANSACTION;
SELECT N'PASS: execute-only SQL and filesystem metadata creation/read, tenant isolation, no retained test rows.' AS Verification;
