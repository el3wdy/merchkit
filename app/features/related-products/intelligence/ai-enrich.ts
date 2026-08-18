import Anthropic from "@anthropic-ai/sdk";
import {
  QuotaExceededError,
  consumeAiUsage,
  masterAnthropicKey,
  refundAiUsage,
} from "../../../control/anthropic-keys.server";
import { loadPlatformSettings } from "../../../control/config";
import { aiEnrichmentAllowed, resolvedFeatures } from "../../../control/service";
import {
  attributeValue,
  dedupeAttributes,
  extractAttributes,
} from "./extract";
import type {
  EngineProduct,
  ExtractedAttribute,
  ProductSnapshot,
} from "./types";

const AI_MODEL = "claude-haiku-4-5";
const AI_COST_CENTS = 1;
const CLASSIFY_TOOL = "classify_product";

type ClassifyProductInput = {
  role: "core" | "accessory" | "pack";
  device_family: string | null;
  compatible_with: string[];
};

export async function enrichWithAI(
  shop: string,
  snapshot: ProductSnapshot,
  baseAttributes: ExtractedAttribute[],
  options?: { forceEnabled?: boolean },
): Promise<ExtractedAttribute[]> {
  let reserved = false;
  try {
    if (alreadyClassified(baseAttributes)) return [];
    if (options?.forceEnabled === false) return [];

    let model = AI_MODEL;
    if (options?.forceEnabled !== true) {
      const settings = await loadPlatformSettings();
      if (settings.aiProvider !== "anthropic") return [];
      const features = await resolvedFeatures(shop);
      if (features.ai_enrichment !== true) return [];
      if (!(await aiEnrichmentAllowed(shop))) return [];
      if (settings.aiModel && settings.aiModel !== "none") model = settings.aiModel;
    }

    const apiKey = masterAnthropicKey();
    if (!apiKey) return [];

    if (options?.forceEnabled !== true) {
      await consumeAiUsage({ shop, count: 1, costCents: AI_COST_CENTS });
      reserved = true;
    }

    const parsed = await classifyWithAnthropic(apiKey, snapshot, model);
    if (!parsed) {
      if (reserved) await refundAiUsage({ shop, count: 1, costCents: AI_COST_CENTS });
      return [];
    }
    return attributesFromClassification(parsed);
  } catch (error) {
    if (reserved) {
      await refundAiUsage({ shop, count: 1, costCents: AI_COST_CENTS }).catch(() => undefined);
    }
    if (error instanceof QuotaExceededError) return [];
    console.error("[merchkit] AI enrichment failed", error);
    return [];
  }
}

export async function applyAiAttributes(
  shop: string,
  products: EngineProduct[],
  options?: { aiEnabled?: boolean },
): Promise<EngineProduct[]> {
  const force =
    options?.aiEnabled === undefined ? undefined : { forceEnabled: options.aiEnabled };
  const next: EngineProduct[] = [];
  for (const product of products) {
    const ai = await enrichWithAI(shop, product.snapshot, product.attributes, force);
    next.push({
      ...product,
      attributes: dedupeAttributes([...product.attributes, ...ai]),
    });
  }
  return next;
}

export async function attributesForIngest(
  shop: string,
  snapshot: ProductSnapshot,
): Promise<ExtractedAttribute[]> {
  const attributes = extractAttributes(snapshot);
  const ai = await enrichWithAI(shop, snapshot, attributes);
  return dedupeAttributes([...attributes, ...ai]);
}

function alreadyClassified(attributes: ExtractedAttribute[]): boolean {
  const role = attributeValue(attributes, "role");
  if (!role) return false;
  if (role === "core") return true;
  return Boolean(attributeValue(attributes, "device_family"));
}

async function classifyWithAnthropic(
  apiKey: string,
  snapshot: ProductSnapshot,
  model: string,
): Promise<ClassifyProductInput | null> {
  const client = new Anthropic({ apiKey });
  const message = await client.messages.create({
    model,
    max_tokens: 256,
    tool_choice: { type: "tool", name: CLASSIFY_TOOL },
    tools: [
      {
        name: CLASSIFY_TOOL,
        description:
          "Classify a Shopify product's merchandising role and the device family it belongs to or fits.",
        input_schema: {
          type: "object",
          properties: {
            role: {
              type: "string",
              enum: ["core", "accessory", "pack"],
            },
            device_family: {
              type: ["string", "null"],
            },
            compatible_with: {
              type: "array",
              items: { type: "string" },
            },
          },
          required: ["role", "device_family", "compatible_with"],
        },
      },
    ],
    messages: [
      {
        role: "user",
        content: productPrompt(snapshot),
      },
    ],
  });
  const block = message.content.find((item) => item.type === "tool_use");
  if (!block || block.name !== CLASSIFY_TOOL) return null;
  return parseClassification(block.input);
}

function productPrompt(snapshot: ProductSnapshot): string {
  const description = snapshot.description.slice(0, 500);
  return [
    "Classify this Shopify product.",
    `title: ${snapshot.title}`,
    `productType: ${snapshot.productType}`,
    `category: ${snapshot.category}`,
    `tags: ${snapshot.tags.join(", ")}`,
    `description: ${description}`,
  ].join("\n");
}

function parseClassification(raw: unknown): ClassifyProductInput | null {
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Record<string, unknown>;
  if (record.role !== "core" && record.role !== "accessory" && record.role !== "pack") {
    return null;
  }
  if (record.device_family != null && typeof record.device_family !== "string") {
    return null;
  }
  if (!Array.isArray(record.compatible_with)) return null;
  const compatible = record.compatible_with.filter(
    (item): item is string => typeof item === "string" && item.trim().length > 0,
  );
  return {
    role: record.role,
    device_family: record.device_family ? record.device_family.trim() || null : null,
    compatible_with: compatible,
  };
}

function attributesFromClassification(parsed: ClassifyProductInput): ExtractedAttribute[] {
  const attributes: ExtractedAttribute[] = [
    {
      attribute: "role",
      normalizedValue: parsed.role,
      originalValue: parsed.role,
      source: "ai",
      confidence: 0.75,
    },
  ];
  if (parsed.device_family) {
    attributes.push({
      attribute: "device_family",
      normalizedValue: parsed.device_family.toLowerCase(),
      originalValue: parsed.device_family,
      source: "ai",
      confidence: 0.75,
    });
  }
  for (const model of parsed.compatible_with) {
    attributes.push({
      attribute: "compatible_models",
      normalizedValue: model.toLowerCase().replace(/\s+/g, " ").trim(),
      originalValue: model,
      source: "ai",
      confidence: 0.75,
    });
  }
  return attributes;
}
