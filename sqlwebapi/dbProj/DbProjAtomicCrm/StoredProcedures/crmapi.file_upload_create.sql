-- Internal procedure used by the authenticated binary-upload endpoint.
CREATE PROCEDURE [crmapi].[file_upload_create]
    @auth_tenant NVARCHAR(255),
    @bucket_id NVARCHAR(128),
    @object_path NVARCHAR(1024),
    @content_type NVARCHAR(255),
    @bytes_length BIGINT,
    @sha256_hex CHAR(64),
    @storage_kind VARCHAR(16) = 'sql',
    @storage_key NVARCHAR(1024) = NULL,
    @data VARBINARY(MAX) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF @auth_tenant IS NULL OR LEN(@auth_tenant) = 0
        THROW 51000, 'A tenant is required.', 1;
    IF @storage_kind NOT IN ('sql', 'filesystem') OR @bytes_length < 0
        THROW 51000, 'Invalid file metadata.', 1;
    IF @storage_kind = 'sql' AND (@data IS NULL OR DATALENGTH(@data) <> @bytes_length OR @storage_key IS NOT NULL)
        THROW 51000, 'SQL file content does not match its metadata.', 1;
    IF @storage_kind = 'filesystem' AND (@data IS NOT NULL OR @storage_key IS NULL OR LEN(@storage_key) = 0)
        THROW 51000, 'Filesystem content requires a storage key and no SQL binary.', 1;

    BEGIN TRANSACTION;

    INSERT INTO crm.buckets (tenant, bucket_id, is_public)
    SELECT @auth_tenant, @bucket_id, 0
    WHERE NOT EXISTS (
        SELECT 1 FROM crm.buckets WITH (UPDLOCK, HOLDLOCK)
        WHERE tenant = @auth_tenant AND bucket_id = @bucket_id
    );

    INSERT INTO crm.objects
        (tenant, bucket_id, object_path, content_type, bytes_length, sha256_hex, storage_kind, storage_key, data)
    VALUES
        (@auth_tenant, @bucket_id, @object_path, @content_type, @bytes_length, @sha256_hex, @storage_kind, @storage_key, @data);

    COMMIT TRANSACTION;
END
