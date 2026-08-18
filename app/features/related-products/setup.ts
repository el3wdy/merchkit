export const SETUP_STEPS = [
  {
    id: "connect",
    title: "Connect the store",
    blurb: "Merchkit is installed and signed in. Related products will be written to this shop only.",
  },
  {
    id: "metafields",
    title: "Create theme metafields",
    blurb: "The theme reads custom.related_products. This step creates that field and the Merchkit lists.",
  },
  {
    id: "catalog",
    title: "Copy the catalog",
    blurb: "Copy products from Shopify into Merchkit. This does not build related products.",
  },
  {
    id: "relationships",
    title: "Build related products",
    blurb: "Score the local catalog and publish matches onto each product. Locked items are skipped.",
  },
  {
    id: "storefront",
    title: "Check a product page",
    blurb: "Open a live product on the storefront. Related items should appear from the metafield the theme already uses. Drafts are skipped for this check.",
  },
] as const;

export type SetupStepId = (typeof SETUP_STEPS)[number]["id"];

export type SetupStepStatus = "done" | "current" | "upcoming" | "running" | "error" | "paused";

export type SetupProgress = {
  complete: boolean;
  currentId: SetupStepId;
  doneCount: number;
  total: number;
  metafieldsReady: boolean;
  catalogReady: boolean;
  relationshipsReady: boolean;
  storefrontConfirmed: boolean;
  rulesConfigured: boolean;
  sampleProduct: SampleProduct | null;
};

export type SampleProduct = {
  id: string;
  title: string;
  handle: string;
  status: string;
  published: boolean;
  available: boolean;
};

export function rankSampleProduct<T extends { available: boolean; relatedCount: number }>(
  rows: T[],
): T | null {
  return (
    rows.find((row) => row.available && row.relatedCount > 0) ??
    rows.find((row) => row.relatedCount > 0) ??
    rows.find((row) => row.available) ??
    rows[0] ??
    null
  );
}

export function setupJobStep(
  featureId: "catalog-sync" | "related-products" | string,
  message: string | null | undefined,
): SetupStepId {
  if (featureId === "catalog-sync") return "catalog";
  const msg = (message ?? "").toLowerCase();
  if (
    /saving product|saving collection|exporting catalog|reading catalog|fetching product|fetching collection|starting catalog|resuming catalog|downloading catalog|waiting for shopify/.test(
      msg,
    )
  ) {
    return "catalog";
  }
  return "relationships";
}

export function stepStatus(
  stepId: SetupStepId,
  progress: SetupProgress,
  runningId: SetupStepId | null,
  errorId: SetupStepId | null,
  pausedId: SetupStepId | null = null,
): SetupStepStatus {
  if (errorId === stepId) return "error";
  if (runningId === stepId) return "running";
  if (pausedId === stepId) return "paused";
  const flags: Record<SetupStepId, boolean> = {
    connect: true,
    metafields: progress.metafieldsReady,
    catalog: progress.catalogReady,
    relationships: progress.relationshipsReady,
    storefront: progress.storefrontConfirmed,
  };
  if (flags[stepId]) return "done";
  if (progress.currentId === stepId) return "current";
  return "upcoming";
}
