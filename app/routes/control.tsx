import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import type { LoaderFunctionArgs } from "react-router";
import {
  Outlet,
  useLoaderData,
  useLocation,
  useNavigation,
  useSubmit,
} from "react-router";
import {
  Banner,
  Box,
  Frame,
  Loading,
  Navigation,
  TopBar,
} from "@shopify/polaris";
import type { IconSource } from "@shopify/polaris";
import {
  AlertTriangleIcon,
  CashDollarIcon,
  ChartVerticalFilledIcon,
  ClockIcon,
  HomeIcon,
  NoteIcon,
  NotificationIcon,
  PersonIcon,
  PersonLockIcon,
  ProductIcon,
  SettingsIcon,
  StoreIcon,
} from "@shopify/polaris-icons";
import "@shopify/polaris/build/esm/styles.css";

import { loadStaff, requireStaff } from "../control/auth.server";
import { loadControlChrome } from "../control/chrome.server";
import { ControlTopBar } from "../control/ControlTopBar";
import { hasCapability, type Capability } from "../control/capabilities";
import {
  ControlPolarisProvider,
  ControlTimezoneProvider,
  IndexPageSkeleton,
  SettingsPageSkeleton,
  ToastHost,
} from "../control/polaris";
import { ControlRouteError } from "../control/polaris/RouteError";
import { DEFAULT_TIMEZONE } from "../format";

type NavItem = {
  label: string;
  href: string;
  capability: Capability;
  icon: IconSource;
};
type NavGroup = { group: string; items: NavItem[] };

const NAV: Array<NavItem | NavGroup> = [
  { label: "Home", href: "/control", capability: "can_view_stores", icon: HomeIcon },
  { label: "Stores", href: "/control/stores", capability: "can_view_stores", icon: StoreIcon },
  {
    group: "Operations",
    items: [
      { label: "Alerts", href: "/control/alerts", capability: "can_view_logs", icon: AlertTriangleIcon },
      { label: "Jobs", href: "/control/jobs", capability: "can_view_logs", icon: ClockIcon },
      { label: "Webhooks", href: "/control/webhooks", capability: "can_view_logs", icon: NotificationIcon },
    ],
  },
  {
    group: "Business",
    items: [
      { label: "Plans", href: "/control/plans", capability: "can_view_billing", icon: ProductIcon },
      { label: "Revenue", href: "/control/revenue", capability: "can_view_billing", icon: CashDollarIcon },
      { label: "Usage", href: "/control/usage", capability: "can_view_usage", icon: ChartVerticalFilledIcon },
    ],
  },
  {
    group: "Access",
    items: [
      { label: "Users", href: "/control/staff", capability: "can_manage_staff", icon: PersonIcon },
      { label: "Roles", href: "/control/staff/roles", capability: "can_manage_staff", icon: PersonLockIcon },
    ],
  },
  {
    group: "Platform",
    items: [
      { label: "Settings", href: "/control/settings", capability: "can_manage_config", icon: SettingsIcon },
      { label: "Audit log", href: "/control/audit", capability: "can_view_logs", icon: NoteIcon },
    ],
  },
];

const CONTROL_LOGO = {
  topBarSource: "/merchkit-logo.svg",
  width: 112,
  accessibilityLabel: "Merchkit",
  url: "/control",
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.pathname === "/control/login") {
    return {
      staff: await loadStaff(request),
      environment: "dev" as const,
      openAlertCount: 0,
      recentAlerts: [],
      timezone: DEFAULT_TIMEZONE,
    };
  }
  const staff = await requireStaff(request);
  return { staff, ...(await loadControlChrome(staff)) };
};

export default function ControlLayout() {
  const { staff, environment, openAlertCount, recentAlerts, timezone } =
    useLoaderData<typeof loader>();
  const location = useLocation();
  const navigation = useNavigation();
  const submit = useSubmit();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const toggleMobileNav = useCallback(() => setMobileNavOpen((open) => !open), []);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [location.pathname]);

  const isActive = useCallback(
    (href: string) => {
      if (href === "/control") return location.pathname === "/control";
      if (href === "/control/staff") {
        return (
          location.pathname === "/control/staff" ||
          /^\/control\/staff\/(?!roles(?:\/|$))[^/]+$/.test(location.pathname)
        );
      }
      return (
        location.pathname === href || location.pathname.startsWith(`${href}/`)
      );
    },
    [location.pathname],
  );

  const sections = useMemo(() => {
    const primary: NavItem[] = [];
    const groups: NavGroup[] = [];
    for (const entry of NAV) {
      if ("href" in entry) {
        if (hasCapability(staff?.capabilities ?? [], entry.capability)) primary.push(entry);
        continue;
      }
      const items = entry.items.filter((item) =>
        hasCapability(staff?.capabilities ?? [], item.capability),
      );
      if (items.length) groups.push({ group: entry.group, items });
    }
    return { primary, groups };
  }, [staff?.capabilities]);

  // The login route renders standalone: no Frame, no navigation, no chrome.
  if (!staff || location.pathname === "/control/login") {
    return (
      <ControlPolarisProvider>
        <ControlTimezoneProvider timeZone={timezone}>
          <Outlet />
        </ControlTimezoneProvider>
      </ControlPolarisProvider>
    );
  }

  const topBar = (
    <ControlTopBar
      staff={staff}
      environment={environment}
      openAlertCount={openAlertCount}
      recentAlerts={recentAlerts}
      onNavigationToggle={toggleMobileNav}
    />
  );

  const sideNav = (
    <Navigation location={location.pathname}>
      <Navigation.Section
        items={sections.primary.map((item) => ({
          label: item.label,
          url: item.href,
          icon: item.icon,
          selected: isActive(item.href),
        }))}
      />
      {sections.groups.map((group) => (
        <Navigation.Section
          key={group.group}
          title={group.group}
          separator
          items={group.items.map((item) => ({
            label: item.label,
            url: item.href,
            icon: item.icon,
            selected: isActive(item.href),
          }))}
        />
      ))}
    </Navigation>
  );

  const pendingPath = navigation.location?.pathname ?? "";
  const showSettingsSkeleton =
    navigation.state === "loading" &&
    pendingPath.startsWith("/control/settings") &&
    !location.pathname.startsWith("/control/settings");

  return (
    <ControlPolarisProvider>
      <ControlTimezoneProvider timeZone={timezone}>
      <Frame
        topBar={topBar}
        navigation={sideNav}
        showMobileNavigation={mobileNavOpen}
        onNavigationDismiss={() => setMobileNavOpen(false)}
        logo={CONTROL_LOGO}
      >
        {navigation.state !== "idle" ? <Loading /> : null}
        <ToastHost>
          {staff.impersonatingShop ? (
            <Box padding="400" paddingBlockEnd="0">
              <Banner
                tone="warning"
                title={`Viewing as merchant ${staff.impersonatingShop}`}
                action={{
                  content: "Exit impersonation",
                  onAction: () => {
                    const data = new FormData();
                    data.set("intent", "exit_impersonation");
                    submit(data, { method: "post", action: "/control/logout" });
                  },
                }}
              >
                <p>
                  Actions you take are recorded against your staff account in the audit
                  log.
                </p>
              </Banner>
            </Box>
          ) : null}
          {showSettingsSkeleton ? <SettingsPageSkeleton title="Settings" /> : <Outlet />}
        </ToastHost>
      </Frame>
      </ControlTimezoneProvider>
    </ControlPolarisProvider>
  );
}

function ChromeFrame({ children }: { children: ReactNode }) {
  return (
    <Frame
      logo={CONTROL_LOGO}
      topBar={<TopBar showNavigationToggle />}
      navigation={
        <Navigation location="/control">
          <Navigation.Section
            items={[
              { label: "Home", url: "/control", icon: HomeIcon, disabled: true },
              { label: "Stores", url: "/control/stores", icon: StoreIcon, disabled: true },
            ]}
          />
        </Navigation>
      }
    >
      {children}
    </Frame>
  );
}

export function HydrateFallback() {
  return (
    <ControlPolarisProvider>
      <ControlTimezoneProvider>
      <ChromeFrame>
        <IndexPageSkeleton title="Merchkit" />
      </ChromeFrame>
      </ControlTimezoneProvider>
    </ControlPolarisProvider>
  );
}

export function ErrorBoundary() {
  return (
    <ControlPolarisProvider>
      <ControlTimezoneProvider>
      <ChromeFrame>
        <ControlRouteError />
      </ChromeFrame>
      </ControlTimezoneProvider>
    </ControlPolarisProvider>
  );
}
