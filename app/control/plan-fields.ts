import type { FeatureKey, PlanLimits } from "./types";

export const LIMIT_FIELDS = [
  {
    key: "maxProducts",
    label: "Products",
    help: "Products available for relationship processing.",
  },
  {
    key: "maxRelationships",
    label: "Relationships",
    help: "Published relationships across the catalog.",
  },
  {
    key: "aiProcessingLimit",
    label: "AI processing",
    help: "Total AI requests each month, including catalog enrichment and proxy keys.",
  },
  {
    key: "aiFreeAllowance",
    label: "AI free allowance",
    help: "Included free AI requests each month. The store's effective monthly cap is the greater of this and AI processing.",
    allowUnlimited: false,
  },
  {
    key: "aiDailyLimit",
    label: "AI daily limit",
    help: "Maximum AI requests per UTC day. Unlimited means no daily cap.",
  },
  {
    key: "rebuildLimit",
    label: "Full rebuilds",
    help: "Full catalog rebuilds each month.",
  },
  {
    key: "historyRetentionDays",
    label: "History retention",
    help: "Days of activity and processing history.",
  },
] as const satisfies ReadonlyArray<{
  key: keyof Pick<
    PlanLimits,
    | "maxProducts"
    | "maxRelationships"
    | "aiProcessingLimit"
    | "aiFreeAllowance"
    | "aiDailyLimit"
    | "rebuildLimit"
    | "historyRetentionDays"
  >;
  label: string;
  help: string;
  allowUnlimited?: boolean;
}>;

export const SERVICE_TOGGLES = [
  [
    "manualRules",
    "Manual rules",
    "Let merchants define their own relationship rules.",
  ],
  [
    "advancedRules",
    "Advanced rules",
    "Include advanced relationship configuration.",
  ],
  [
    "webhookSync",
    "Webhook processing",
    "Process catalog changes from Shopify webhooks.",
  ],
  [
    "catalogIntelligence",
    "Catalog intelligence",
    "Use catalog signals to improve suggestions.",
  ],
  [
    "priorityProcessing",
    "Priority processing",
    "Prioritize jobs for this plan.",
  ],
] as const satisfies ReadonlyArray<
  [keyof Pick<PlanLimits, "manualRules" | "advancedRules" | "webhookSync" | "catalogIntelligence" | "priorityProcessing">, string, string]
>;

export const FEATURE_DETAILS: Record<
  FeatureKey,
  { label: string; description: string }
> = {
  automatic_relationships: {
    label: "Automatic relationships",
    description: "Generate relationship recommendations as catalog data changes.",
  },
  manual_relationships: {
    label: "Manual relationships",
    description: "Allow merchants to create and manage relationships themselves.",
  },
  advanced_configuration: {
    label: "Advanced configuration",
    description: "Give merchants access to advanced relationship controls.",
  },
  catalog_intelligence: {
    label: "Catalog intelligence",
    description: "Use catalog signals to improve relationship quality.",
  },
  ai_enrichment: {
    label: "AI enrichment",
    description: "Enable AI-assisted product understanding and enrichment.",
  },
  cross_sell: {
    label: "Cross-sell",
    description: "Generate complementary product recommendations.",
  },
  compatibility_engine: {
    label: "Compatibility engine",
    description: "Generate compatibility-based recommendations.",
  },
  incremental_sync: {
    label: "Incremental sync",
    description: "Process catalog changes without a full rebuild.",
  },
  webhooks: {
    label: "Webhook sync",
    description: "Keep the catalog current from Shopify webhook events.",
  },
  metafield_publish: {
    label: "Metafield publishing",
    description: "Publish approved relationships to Shopify metafields.",
  },
  automatic_publish: {
    label: "Automatic publishing",
    description: "Publish generated relationships without manual review.",
  },
};

export const SUPPORT_OPTIONS = [
  { label: "Community", value: "community" },
  { label: "Email", value: "email" },
  { label: "Priority", value: "priority" },
  { label: "Dedicated", value: "dedicated" },
];

export function formatLimit(value: number | null): string {
  return value === null ? "Unlimited" : String(value);
}
