"""Test tenant-name immutability in an isolated, disposable SQL Server database."""
from pathlib import Path
import argparse
import subprocess
import uuid

parser = argparse.ArgumentParser()
parser.add_argument('--container', required=True)
args = parser.parse_args()
root = Path(__file__).resolve().parents[1] / 'dbProj/DbProjAtomicCrm'
database = 'UpTextTenantNameTest_' + uuid.uuid4().hex
command = ['docker', 'exec', '-i', args.container, 'sh', '-c',
    'export SQLCMDPASSWORD; if [ -f /run/secrets/mssql_sa_password ]; then '
    'SQLCMDPASSWORD=$(cat /run/secrets/mssql_sa_password); else '
    'SQLCMDPASSWORD="${MSSQL_SA_PASSWORD:-$SA_PASSWORD}"; fi; '
    'exec /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -C -b -r1']


def execute(sql):
    result = subprocess.run(command, input=sql, capture_output=True, text=True)
    if result.returncode:
        raise RuntimeError(result.stdout + result.stderr)


created = False
try:
    execute(f'CREATE DATABASE [{database}];\nGO\n')
    created = True
    ddl = f'USE [{database}];\nGO\nCREATE SCHEMA crm;\nGO\n'
    for path in ['Tables/crm.tenants.sql', 'Triggers/crm.tenants.name_readonly.sql']:
        ddl += (root / path).read_text() + '\nGO\n'
    execute(ddl + '''
INSERT crm.tenants(name, display_name) VALUES (N'demo', N'Demo');
UPDATE crm.tenants SET display_name=N'New label', active=0 WHERE name=N'demo';
IF NOT EXISTS (SELECT 1 FROM crm.tenants WHERE name=N'demo' AND display_name=N'New label' AND active=0)
    THROW 50999, 'Editing tenant settings was blocked.', 1;
BEGIN TRY
    UPDATE crm.tenants SET name=N'other' WHERE name=N'demo';
    THROW 50999, 'Tenant rename was allowed.', 1;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() <> 51010 THROW;
END CATCH;
BEGIN TRY
    UPDATE crm.tenants SET name=N'Demo' WHERE name=N'demo';
    THROW 50999, 'Case-only tenant rename was allowed.', 1;
END TRY
BEGIN CATCH
    IF ERROR_NUMBER() <> 51010 THROW;
END CATCH;
IF NOT EXISTS (SELECT 1 FROM crm.tenants WHERE name COLLATE Latin1_General_BIN2=N'demo')
    THROW 50999, 'Rename attempt changed the original tenant.', 1;
''')
    print('PASS: tenant names cannot be renamed, including case-only changes; display_name and active remain editable.')
finally:
    if created:
        execute(f'USE master;\nDROP DATABASE [{database}];\n')
