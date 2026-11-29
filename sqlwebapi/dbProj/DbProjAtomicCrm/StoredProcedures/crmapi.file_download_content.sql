-- Only the dedicated signed-download endpoint invokes this procedure.
CREATE PROCEDURE [crmapi].[file_download_content]
    @auth_tenant NVARCHAR(255),
    @bucket_id NVARCHAR(128),
    @object_path NVARCHAR(1024)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT content_type, data, storage_kind, storage_key, bytes_length
    FROM crm.objects
    WHERE tenant = @auth_tenant
      AND bucket_id = @bucket_id
      AND object_path = @object_path;
END
