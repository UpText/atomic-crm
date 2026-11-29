import { FileImage } from "@/components/ui/file-media";
import { useMutation } from "@tanstack/react-query";
import type { CrmDataProvider } from "../providers/sqlwebapi/dataProvider";
import {
  Building2,
  Download,
  FileText,
  Import,
  Settings,
  RefreshCw,
  User,
  Users,
} from "lucide-react";
import {
  CanAccess,
  useNotify,
  useDataProvider,
  useRefresh,
  usePermissions,
  useTranslate,
  useUserMenu,
} from "ra-core";
import { Link, matchPath, useLocation } from "react-router";
import { RefreshButton } from "@/components/admin/refresh-button";
import { ThemeModeToggle } from "@/components/admin/theme-mode-toggle";
import { UserMenu } from "@/components/admin/user-menu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";

import { ChangelogPage } from "../misc/ChangelogPage";
import { useExportToJson } from "../misc/useExportToJson";
import { useConfigurationContext } from "../root/ConfigurationContext";
import { ImportPage } from "../misc/ImportPage";
import { hasSqlWebApiUrl } from "../providers/sqlwebapi/runtimeConfig";
import { getStoredAuth } from "../providers/sqlwebapi/token";

const Header = () => {
  const { darkModeLogo, lightModeLogo, title } = useConfigurationContext();
  const location = useLocation();
  const translate = useTranslate();
  const isSqlWebApi = hasSqlWebApiUrl();
  const { permissions } = usePermissions();
  const currentTenant = getStoredAuth()?.tenant;
  const canManageTenants =
    isSqlWebApi && currentTenant === "admin" && permissions === "admin";

  let currentPath: string | boolean = "/";
  if (matchPath("/", location.pathname)) {
    currentPath = "/";
  } else if (matchPath("/contacts/*", location.pathname)) {
    currentPath = "/contacts";
  } else if (matchPath("/companies/*", location.pathname)) {
    currentPath = "/companies";
  } else if (matchPath("/deals/*", location.pathname)) {
    currentPath = "/deals";
  } else {
    currentPath = false;
  }

  return (
    <>
      <nav className="grow">
        <header className="bg-secondary">
          <div className="px-4">
            <div className="flex justify-between items-center flex-1">
              <Link
                to="/"
                className="flex items-center gap-2 text-secondary-foreground no-underline"
              >
                <FileImage
                  className="[.light_&]:hidden h-6"
                  src={darkModeLogo}
                  alt={title}
                />
                <FileImage
                  className="[.dark_&]:hidden h-6"
                  src={lightModeLogo}
                  alt={title}
                />
                <h1 className="text-xl font-semibold">{title}</h1>
              </Link>
              <div>
                <nav className="flex">
                  <NavigationTab
                    label={translate("ra.page.dashboard")}
                    to="/"
                    isActive={currentPath === "/"}
                  />
                  <NavigationTab
                    label={translate("resources.contacts.name", {
                      smart_count: 2,
                    })}
                    to="/contacts"
                    isActive={currentPath === "/contacts"}
                  />
                  <NavigationTab
                    label={translate("resources.companies.name", {
                      smart_count: 2,
                    })}
                    to="/companies"
                    isActive={currentPath === "/companies"}
                  />
                  <NavigationTab
                    label={translate("resources.deals.name", {
                      smart_count: 2,
                    })}
                    to="/deals"
                    isActive={currentPath === "/deals"}
                  />
                </nav>
              </div>
              <div className="flex items-center">
                <ThemeModeToggle />
                <RefreshButton />
                <UserMenu>
                  <ProfileMenu />
                  <CanAccess resource="sales" action="list">
                    <UsersMenu />
                  </CanAccess>
                  {canManageTenants ? (
                    <CanAccess resource="tenants" action="list">
                      <TenantsMenu />
                    </CanAccess>
                  ) : null}
                  {canManageTenants ? <SyncTenantAdminMenu /> : null}
                  <CanAccess resource="configuration" action="edit">
                    <SettingsMenu />
                  </CanAccess>
                  {permissions === "admin" ? <ExportDataMenuItem /> : null}
                  {permissions === "admin" ? <ImportFromJsonMenuItem /> : null}
                  {permissions === "admin" ? <ChangelogMenuItem /> : null}
                </UserMenu>
              </div>
            </div>
          </div>
        </header>
      </nav>
    </>
  );
};

const NavigationTab = ({
  label,
  to,
  isActive,
}: {
  label: string;
  to: string;
  isActive: boolean;
}) => (
  <Link
    to={to}
    className={`px-6 py-3 text-sm font-medium transition-colors border-b-2 ${
      isActive
        ? "text-secondary-foreground border-secondary-foreground"
        : "text-secondary-foreground/70 border-transparent hover:text-secondary-foreground/80"
    }`}
  >
    {label}
  </Link>
);

const UsersMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<UsersMenu> must be used inside <UserMenu?");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/sales" className="flex items-center gap-2">
        <Users />
        {translate("resources.sales.name", { smart_count: 2 })}
      </Link>
    </DropdownMenuItem>
  );
};

const ProfileMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ProfileMenu> must be used inside <UserMenu?");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/profile" className="flex items-center gap-2">
        <User />
        {translate("crm.profile.title")}
      </Link>
    </DropdownMenuItem>
  );
};

const SettingsMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<SettingsMenu> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/settings" className="flex items-center gap-2">
        <Settings />
        {translate("crm.settings.title")}
      </Link>
    </DropdownMenuItem>
  );
};

const TenantsMenu = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<TenantsMenu> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to="/tenants" className="flex items-center gap-2">
        <Building2 />
        {translate("resources.tenants.name", { smart_count: 2 })}
      </Link>
    </DropdownMenuItem>
  );
};

const SyncTenantAdminMenu = () => {
  const dataProvider = useDataProvider<CrmDataProvider>();
  const notify = useNotify();
  const refresh = useRefresh();
  const translate = useTranslate();
  const { mutate, isPending } = useMutation({
    mutationFn: () => dataProvider.syncTenantAdmin(),
    onSuccess: (result) => {
      refresh();
      notify(
        `Sync complete: ${result.companies_synced} customers (${result.companies_created} new), ${result.contacts_synced} contacts (${result.contacts_created} new).`,
        { type: "success", autoHideDuration: 10000 },
      );
    },
    onError: (error) => notify(error.message, { type: "error" }),
  });
  return (
    <DropdownMenuItem
      disabled={isPending}
      onSelect={(event) => {
        event.preventDefault();
        mutate();
      }}
      className="flex items-center gap-2"
    >
      <RefreshCw className={isPending ? "animate-spin" : undefined} />
      {translate(
        isPending ? "crm.header.syncing_tenants" : "crm.header.sync_tenants",
        {
          _: isPending ? "Syncing tenants…" : "Sync tenants to customers",
        },
      )}
    </DropdownMenuItem>
  );
};

const ImportFromJsonMenuItem = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ImportFromJsonMenuItem> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to={ImportPage.path} className="flex items-center gap-2">
        <Import />
        {translate("crm.header.import_data")}
      </Link>
    </DropdownMenuItem>
  );
};

const ExportDataMenuItem = () => {
  const translate = useTranslate();
  const notify = useNotify();
  const userMenuContext = useUserMenu();
  const [exportState, exportFile] = useExportToJson();

  if (!userMenuContext) {
    throw new Error("<ExportDataMenuItem> must be used inside <UserMenu>");
  }

  return (
    <DropdownMenuItem
      onClick={() => {
        void exportFile()
          .then(() => {
            notify("crm.import.status.export_complete", {
              messageArgs: { _: "Export complete." },
            });
          })
          .catch((error) => {
            notify(error.message || "Unable to export data.", {
              type: "error",
            });
          });
        userMenuContext.onClose();
      }}
      disabled={exportState.status === "exporting"}
      className="flex items-center gap-2"
    >
      <Download />
      {translate("crm.import.action.export")}
    </DropdownMenuItem>
  );
};

const ChangelogMenuItem = () => {
  const translate = useTranslate();
  const userMenuContext = useUserMenu();
  if (!userMenuContext) {
    throw new Error("<ChangelogMenuItem> must be used inside <UserMenu>");
  }
  return (
    <DropdownMenuItem asChild onClick={userMenuContext.onClose}>
      <Link to={ChangelogPage.path} className="flex items-center gap-2">
        <FileText />
        {translate("crm.changelog.title")}
      </Link>
    </DropdownMenuItem>
  );
};
export default Header;
