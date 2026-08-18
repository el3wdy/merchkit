import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptySnapshot } from "../../app/features/related-products/snapshot";
import type { ExtractedAttribute } from "../../app/features/related-products/intelligence/types";

const loadPlatformSettings = vi.fn();
const resolvedFeatures = vi.fn();
const aiEnrichmentAllowed = vi.fn();
const consumeAiUsage = vi.fn();
const refundAiUsage = vi.fn();
const messagesCreate = vi.fn();

vi.mock("../../app/control/config", () => ({
  loadPlatformSettings: (...args: unknown[]) => loadPlatformSettings(...args),
}));

vi.mock("../../app/control/service", () => ({
  resolvedFeatures: (...args: unknown[]) => resolvedFeatures(...args),
  aiEnrichmentAllowed: (...args: unknown[]) => aiEnrichmentAllowed(...args),
}));

vi.mock("../../app/control/anthropic-keys.server", () => ({
  QuotaExceededError: class QuotaExceededError extends Error {},
  consumeAiUsage: (...args: unknown[]) => consumeAiUsage(...args),
  refundAiUsage: (...args: unknown[]) => refundAiUsage(...args),
  masterAnthropicKey: () => process.env.ANTHROPIC_API_KEY?.trim() || null,
}));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class Anthropic {
    messages = { create: messagesCreate };
  },
}));

const confident: ExtractedAttribute[] = [
  {
    attribute: "role",
    normalizedValue: "accessory",
    originalValue: "accessory",
    source: "taxonomy",
    confidence: 0.85,
  },
  {
    attribute: "device_family",
    normalizedValue: "mobile phone",
    originalValue: "Mobile Phone",
    source: "taxonomy",
    confidence: 0.8,
  },
];

const ordinaryCore: ExtractedAttribute[] = [
  {
    attribute: "role",
    normalizedValue: "core",
    originalValue: "core",
    source: "inferred",
    confidence: 0.6,
  },
];

const ambiguousAccessory: ExtractedAttribute[] = [
  {
    attribute: "role",
    normalizedValue: "accessory",
    originalValue: "accessory",
    source: "inferred",
    confidence: 0.6,
  },
];

describe("enrichWithAI", () => {
  beforeEach(() => {
    loadPlatformSettings.mockReset();
    resolvedFeatures.mockReset();
    aiEnrichmentAllowed.mockReset();
    consumeAiUsage.mockReset();
    refundAiUsage.mockReset();
    messagesCreate.mockReset();
    process.env.ANTHROPIC_API_KEY = "test-key";
    loadPlatformSettings.mockResolvedValue({ aiProvider: "anthropic" });
    resolvedFeatures.mockResolvedValue({ ai_enrichment: true });
    aiEnrichmentAllowed.mockResolvedValue(true);
    consumeAiUsage.mockResolvedValue(undefined);
    refundAiUsage.mockResolvedValue(undefined);
  });

  it("returns [] when platform AI is off without calling Anthropic", async () => {
    loadPlatformSettings.mockResolvedValue({ aiProvider: "none" });
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    const result = await enrichWithAI(
      "demo.myshopify.com",
      emptySnapshot(),
      ambiguousAccessory,
    );
    expect(result).toEqual([]);
    expect(messagesCreate).not.toHaveBeenCalled();
  });

  it("returns [] when the shop feature is off", async () => {
    resolvedFeatures.mockResolvedValue({ ai_enrichment: false });
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    const result = await enrichWithAI(
      "demo.myshopify.com",
      emptySnapshot(),
      ambiguousAccessory,
    );
    expect(result).toEqual([]);
    expect(messagesCreate).not.toHaveBeenCalled();
  });

  it("returns [] when the monthly usage limit is reached", async () => {
    aiEnrichmentAllowed.mockResolvedValue(false);
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    const result = await enrichWithAI(
      "demo.myshopify.com",
      emptySnapshot(),
      ambiguousAccessory,
    );
    expect(result).toEqual([]);
    expect(messagesCreate).not.toHaveBeenCalled();
  });

  it("skips Anthropic for an ordinary core product with no device_family", async () => {
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    const result = await enrichWithAI(
      "demo.myshopify.com",
      emptySnapshot(),
      ordinaryCore,
    );
    expect(result).toEqual([]);
    expect(messagesCreate).not.toHaveBeenCalled();
    expect(loadPlatformSettings).not.toHaveBeenCalled();
  });

  it("skips Anthropic when taxonomy already classified role and family", async () => {
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    const result = await enrichWithAI("demo.myshopify.com", emptySnapshot(), confident);
    expect(result).toEqual([]);
    expect(messagesCreate).not.toHaveBeenCalled();
    expect(loadPlatformSettings).not.toHaveBeenCalled();
  });

  it("returns [] when the SDK throws and does not propagate", async () => {
    messagesCreate.mockRejectedValue(new Error("network down"));
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    await expect(
      enrichWithAI("demo.myshopify.com", emptySnapshot(), ambiguousAccessory),
    ).resolves.toEqual([]);
    expect(refundAiUsage).toHaveBeenCalled();
  });

  it("maps a successful tool call to ai attributes and bumps usage", async () => {
    messagesCreate.mockResolvedValue({
      content: [
        {
          type: "tool_use",
          name: "classify_product",
          input: {
            role: "accessory",
            device_family: "watch",
            compatible_with: ["Apple Watch Ultra"],
          },
        },
      ],
    });
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    const result = await enrichWithAI(
      "demo.myshopify.com",
      emptySnapshot(),
      ambiguousAccessory,
    );
    expect(result).toEqual([
      {
        attribute: "role",
        normalizedValue: "accessory",
        originalValue: "accessory",
        source: "ai",
        confidence: 0.75,
      },
      {
        attribute: "device_family",
        normalizedValue: "watch",
        originalValue: "watch",
        source: "ai",
        confidence: 0.75,
      },
      {
        attribute: "compatible_models",
        normalizedValue: "apple watch ultra",
        originalValue: "Apple Watch Ultra",
        source: "ai",
        confidence: 0.75,
      },
    ]);
    expect(consumeAiUsage).toHaveBeenCalledWith({
      shop: "demo.myshopify.com",
      count: 1,
      costCents: 1,
    });
  });

  it("does not bump usage when forceEnabled is true", async () => {
    messagesCreate.mockResolvedValue({
      content: [
        {
          type: "tool_use",
          name: "classify_product",
          input: { role: "core", device_family: "watch", compatible_with: [] },
        },
      ],
    });
    const { enrichWithAI } = await import(
      "../../app/features/related-products/intelligence/ai-enrich"
    );
    await enrichWithAI("demo.myshopify.com", emptySnapshot(), ambiguousAccessory, {
      forceEnabled: true,
    });
    expect(loadPlatformSettings).not.toHaveBeenCalled();
    expect(consumeAiUsage).not.toHaveBeenCalled();
    expect(messagesCreate).toHaveBeenCalled();
  });
});
