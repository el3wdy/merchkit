import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useFetcher,
  useLocation,
  useNavigate,
  useSubmit,
} from "react-router";
import {
  Icon,
  Text,
  TopBar,
} from "@shopify/polaris";
import type {
  ActionListSection,
  IconableAction,
} from "@shopify/polaris";
import {
  ExitIcon,
  NotificationIcon,
  PersonIcon,
  PersonLockIcon,
  ProfileIcon,
  SettingsIcon,
} from "@shopify/polaris-icons";

import { hasCapability, type Capability } from "./capabilities";
import {
  allowedSearchKinds,
  searchFieldPlaceholder,
  type SearchHit,
  type SearchHitKind,
} from "./search-hits";
import { SearchSpotlight } from "./SearchSpotlight";

type Staff = {
  id: string;
  name: string;
  email: string;
  roleName: string;
  capabilities: Capability[];
};

type AlertItem = {
  id: string;
  message: string;
  shop: string | null;
  severity: string;
};

type SearchPageData = {
  q: string;
  kind: SearchHitKind | null;
  hits: SearchHit[];
};

type ControlTopBarProps = {
  staff: Staff;
  environment: "live" | "dev";
  openAlertCount: number;
  recentAlerts: AlertItem[];
  onNavigationToggle: () => void;
};

export function ControlTopBar({
  staff,
  environment,
  openAlertCount,
  recentAlerts,
  onNavigationToggle,
}: ControlTopBarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const submit = useSubmit();
  const searchFetcher = useFetcher<SearchPageData>();
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [searchValue, setSearchValue] = useState("");
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [kind, setKind] = useState<SearchHitKind | null>(null);
  // Start with the SSR-safe default and only read navigator.userAgent after
  // mount — reading it during the client's first render (even in a lazy
  // useState initializer) runs before hydration reconciles and produces a
  // server/client markup mismatch.
  const [placeholder, setPlaceholder] = useState(() => searchFieldPlaceholder(""));
  useEffect(() => {
    setPlaceholder(searchFieldPlaceholder(navigator.userAgent));
  }, []);

  const query = searchValue.trim();
  const allowedKinds = useMemo(
    () => allowedSearchKinds(staff.capabilities),
    [staff.capabilities],
  );
  const canViewLogs = hasCapability(staff.capabilities, "can_view_logs");
  const canManageStaff = hasCapability(staff.capabilities, "can_manage_staff");
  const canManageConfig = hasCapability(staff.capabilities, "can_manage_config");

  const dismissSearch = useCallback(() => {
    setSearchValue("");
    setOverlayOpen(false);
    setKind(null);
  }, []);

  const openSearch = useCallback(() => {
    setAlertsOpen(false);
    setUserMenuOpen(false);
    setOverlayOpen(true);
  }, []);

  const runSearch = useCallback(() => {
    if (!query) return;
    const params = new URLSearchParams({ q: query });
    if (kind) params.set("kind", kind);
    dismissSearch();
    navigate(`/control/search?${params}`);
  }, [dismissSearch, kind, navigate, query]);

  useEffect(() => {
    setUserMenuOpen(false);
    setAlertsOpen(false);
    dismissSearch();
  }, [dismissSearch, location.pathname, location.search]);

  useEffect(() => {
    if (query.length < 2 || !overlayOpen) return;
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams({ q: query });
      if (kind) params.set("kind", kind);
      void searchFetcher.load(`/control/search?${params}`);
    }, 200);
    return () => window.clearTimeout(timer);
    // Query/kind are the inputs; fetcher identity changes every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, kind, overlayOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const shortcut = (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k";
      if (shortcut) {
        event.preventDefault();
        openSearch();
        return;
      }
      if (event.key === "Escape" && overlayOpen) {
        event.preventDefault();
        dismissSearch();
        return;
      }
      if (event.key === "Enter" && overlayOpen && query) {
        event.preventDefault();
        runSearch();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dismissSearch, openSearch, overlayOpen, query, runSearch]);

  const hits =
    searchFetcher.data?.q === query &&
    (searchFetcher.data.kind ?? null) === kind
      ? searchFetcher.data.hits
      : [];
  const searching = searchFetcher.state !== "idle" && query.length >= 2;

  const userMenuActions = useMemo(() => {
    const sections: Array<{ items: IconableAction[] }> = [
      {
        items: [
          {
            content: `Signed in as ${staff.email}`,
            icon: ProfileIcon,
            url: canManageStaff ? `/control/staff/${staff.id}` : undefined,
          },
        ],
      },
    ];
    if (canManageStaff) {
      sections.push({
        items: [
          { content: "Users", icon: PersonIcon, url: "/control/staff" },
          { content: "Roles", icon: PersonLockIcon, url: "/control/staff/roles" },
        ],
      });
    }
    if (canManageConfig) {
      sections.push({
        items: [{ content: "Settings", icon: SettingsIcon, url: "/control/settings" }],
      });
    }
    sections.push({
      items: [
        {
          content: "Log out",
          icon: ExitIcon,
          onAction: () => submit(null, { method: "post", action: "/control/logout" }),
        },
      ],
    });
    return sections;
  }, [canManageConfig, canManageStaff, staff.email, staff.id, submit]);

  const alertActions = useMemo((): ActionListSection[] => {
    if (recentAlerts.length === 0) {
      return [
        { items: [{ content: "You're all caught up", disabled: true }] },
        { items: [{ content: "View all alerts", url: "/control/alerts" }] },
      ];
    }
    return [
      {
        items: recentAlerts.map((alert) => ({
          content: alert.message,
          helpText: [alert.shop, alert.severity].filter(Boolean).join(" · "),
          url: "/control/alerts",
        })),
      },
      {
        items: [
          {
            content:
              openAlertCount > recentAlerts.length
                ? `View all ${openAlertCount} open alerts`
                : "View all alerts",
            url: "/control/alerts",
          },
        ],
      },
    ];
  }, [openAlertCount, recentAlerts]);

  return (
    <>
    <TopBar
      showNavigationToggle
      onNavigationToggle={onNavigationToggle}
      searchField={
        <TopBar.SearchField
          value={overlayOpen ? "" : searchValue}
          active={overlayOpen}
          onChange={(value) => {
            setSearchValue(value);
            openSearch();
          }}
          onFocus={openSearch}
          onCancel={dismissSearch}
          placeholder={placeholder}
          showFocusBorder
        />
      }
      secondaryMenu={
        canViewLogs ? (
          <TopBar.Menu
            open={alertsOpen}
            onOpen={() => {
              setUserMenuOpen(false);
              setAlertsOpen(true);
            }}
            onClose={() => setAlertsOpen(false)}
            accessibilityLabel={
              openAlertCount
                ? `Alerts, ${openAlertCount} open`
                : "Alerts"
            }
            activatorContent={
              <span>
                <Icon source={NotificationIcon} tone="inherit" />
                <Text as="span" visuallyHidden>
                  {openAlertCount ? `${openAlertCount} open alerts` : "Alerts"}
                </Text>
              </span>
            }
            actions={alertActions}
          />
        ) : null
      }
      userMenu={
        <TopBar.UserMenu
          name={staff.name}
          detail={environment}
          initials={initialsOf(staff.name)}
          open={userMenuOpen}
          onToggle={() => {
            setAlertsOpen(false);
            setUserMenuOpen((open) => !open);
          }}
          accessibilityLabel={`Account menu for ${staff.email}`}
          customWidth="16rem"
          actions={userMenuActions}
        />
      }
    />
    {overlayOpen ? (
      <SearchSpotlight
        query={query}
        searchValue={searchValue}
        kind={kind}
        allowedKinds={allowedKinds}
        hits={hits}
        searching={searching}
        onQueryChange={setSearchValue}
        onSelectKind={setKind}
        onDismiss={dismissSearch}
        onSearchAll={runSearch}
      />
    ) : null}
    </>
  );
}

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("") || "M"
  );
}
