import type { Feature } from "./types";

const features = new Map<string, Feature>();

export function registerFeature(feature: Feature): void {
  features.set(feature.id, feature);
}

export function listFeatures(): Feature[] {
  return [...features.values()];
}

export function getFeature(id: string): Feature | undefined {
  return features.get(id);
}

export function webhookTopicsFromFeatures(): string[] {
  return [
    ...new Set(listFeatures().flatMap((feature) => feature.webhookTopics)),
  ];
}
