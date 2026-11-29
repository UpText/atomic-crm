-- Run as a database administrator against a local/test database containing files:
-- sqlcmd ... -d TryCrm -v ServiceUserName=upservice -i file_download_execute_only.sql
-- No data or permission changes are made. Fails unless the API user is execute-only.
SET NOCOUNT ON;
DECLARE @service_user SYSNAME = N'$(ServiceUserName)';
DECLARE @other_tenant NVARCHAR(255) = N'file-test-' + CONVERT(NVARCHAR(36), NEWID());
DECLARE @tenant NVARCHAR(255), @bucket NVARCHAR(128), @path NVARCHAR(1024), @files NVARCHAR(MAX);
SELECT TOP (1) @tenant = tenant, @bucket = bucket_id, @path = object_path
FROM crm.objects WHERE storage_kind = 'sql';
IF @path IS NULL THROW 51000, 'No stored file available for verification.', 1;
SET @files = (SELECT @bucket AS BucketId, @path AS ObjectPath FOR JSON PATH);
DECLARE @found TABLE (bucket_id NVARCHAR(128), object_path NVARCHAR(1024));
DECLARE @content TABLE (content_type NVARCHAR(255), data VARBINARY(MAX), storage_kind VARCHAR(16), storage_key NVARCHAR(1024), bytes_length BIGINT);
EXECUTE AS USER = @service_user;
IF HAS_PERMS_BY_NAME(N'crm.objects', N'OBJECT', N'SELECT') <> 0
    THROW 51001, 'Expected the API account to retain no table SELECT permission.', 1;
INSERT INTO @found EXEC crmapi.file_download_lookup @auth_tenant = @tenant, @files = @files;
IF (SELECT COUNT(*) FROM @found) <> 1 THROW 51002, 'File lookup failed under execute-only account.', 1;
DELETE FROM @found;
INSERT INTO @found EXEC crmapi.file_download_lookup @auth_tenant = @other_tenant, @files = @files;
IF EXISTS (SELECT 1 FROM @found) THROW 51003, 'Cross-tenant file metadata leaked.', 1;
INSERT INTO @content EXEC crmapi.file_download_content @auth_tenant = @tenant, @bucket_id = @bucket, @object_path = @path;
IF NOT EXISTS (SELECT 1 FROM @content WHERE DATALENGTH(data) > 0) THROW 51004, 'File download failed under execute-only account.', 1;
DELETE FROM @content;
INSERT INTO @content EXEC crmapi.file_download_content @auth_tenant = @other_tenant, @bucket_id = @bucket, @object_path = @path;
IF EXISTS (SELECT 1 FROM @content) THROW 51005, 'Cross-tenant file content leaked.', 1;
REVERT;
SELECT N'PASS: lookup/content execute without SELECT; other-tenant metadata/content remain inaccessible.' AS Verification;
