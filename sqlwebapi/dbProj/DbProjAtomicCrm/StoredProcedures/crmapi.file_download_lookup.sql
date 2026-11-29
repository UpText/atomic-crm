-- Internal API procedure: no HTTP verb suffix, so the generic REST executor
-- cannot expose it as a resource. SQLWebAPI supplies the validated tenant.
CREATE PROCEDURE [crmapi].[file_download_lookup]
    @auth_tenant NVARCHAR(255),
    @files NVARCHAR(MAX)
AS
BEGIN
    SET NOCOUNT ON;

    SELECT o.bucket_id, o.object_path
    FROM crm.objects AS o
    INNER JOIN OPENJSON(@files)
        WITH (BucketId NVARCHAR(128), ObjectPath NVARCHAR(1024)) AS f
        ON o.bucket_id = f.BucketId
        AND o.object_path = f.ObjectPath
    WHERE o.tenant = @auth_tenant;
END
