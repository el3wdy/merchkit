import { Tabs } from "@shopify/polaris";
import type { TabProps } from "@shopify/polaris";

export type AnalyticsTab = "revenue" | "usage";

/**
 * Sub-navigation shared by the two analytics pages. Each tab carries a `url`,
 * so Polaris renders it as a link and the route itself — not local state —
 * decides which one is selected.
 */
const TABS: TabProps[] = [
  { id: "analytics-revenue", content: "Revenue", url: "/control/revenue" },
  { id: "analytics-usage", content: "Usage", url: "/control/usage" },
];

export function AnalyticsTabs({ current }: { current: AnalyticsTab }) {
  return (
    <Tabs
      tabs={TABS}
      selected={TABS.findIndex((tab) => tab.id === `analytics-${current}`)}
      fitted={false}
    />
  );
}
