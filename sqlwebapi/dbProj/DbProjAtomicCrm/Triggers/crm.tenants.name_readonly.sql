CREATE TRIGGER [crm].[tenants_name_readonly]
ON [crm].[tenants]
AFTER UPDATE
AS
BEGIN
    SET NOCOUNT ON;
    -- Tenant names are durable authentication and storage identifiers. The
    -- editable display_name is the supported way to change their visible label.
    IF UPDATE([name])
        THROW 51010, 'Tenant names are read-only. Change display_name instead.', 1;
END
