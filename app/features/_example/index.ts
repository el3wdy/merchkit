import type { Feature } from "../../platform/types";

/**
 * Copy this folder, implement the Feature contract, then register it in ../index.ts.
 * Do not put business rules in app/platform — keep them in the feature folder.
 */
export const exampleFeature: Feature = {
  id: "example",
  name: "Example",
  nav: { label: "Example", path: "/app/example" },
  metafieldDefinitions: [],
  webhookTopics: [],
  async onInstall() {
    return;
  },
  async onWebhook() {
    return;
  },
};
