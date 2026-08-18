export type AdminClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export type MetafieldDefinitionInput = {
  name: string;
  namespace: string;
  key: string;
  type: string;
  ownerType: "PRODUCT" | "COLLECTION" | "SHOP";
  description?: string;
};

export type Feature = {
  id: string;
  name: string;
  nav: { label: string; path: string };
  metafieldDefinitions: MetafieldDefinitionInput[];
  webhookTopics: string[];
  onInstall: (admin: AdminClient, shop: string) => Promise<void>;
  onWebhook: (
    topic: string,
    payload: Record<string, unknown>,
    admin: AdminClient,
    shop: string,
  ) => Promise<string | void>;
  onRebuild?: (
    admin: AdminClient,
    shop: string,
    jobId: string,
    signal: AbortSignal,
  ) => Promise<string | void>;
};

export type ShopSettings = {
  features: Record<string, { enabled: boolean } & Record<string, unknown>>;
  setup?: {
    storefrontConfirmed?: boolean;
    rulesConfigured?: boolean;
  };
};
