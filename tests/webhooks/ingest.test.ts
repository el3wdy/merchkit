import { beforeEach, describe, expect, it, vi } from "vitest";
import { emptySnapshot } from "../../app/features/related-products/snapshot";

const create = vi.fn();
const findUnique = vi.fn();
const update = vi.fn();
const updateMany = vi.fn();
const productFindUnique = vi.fn();
const enqueueWebhook = vi.fn();

vi.mock("../../app/db.server", () => ({
  default: {
    webhookEvent: { create, findUnique, update, updateMany },
    productRecord: { findUnique: productFindUnique },
  },
}));

vi.mock("../../app/platform/jobs", () => ({
  enqueueWebhook,
  isJobRunning: vi.fn(async () => false),
}));

describe("acceptCatalogWebhook", () => {
  beforeEach(() => {
    create.mockReset();
    findUnique.mockReset();
    update.mockReset();
    updateMany.mockReset();
    productFindUnique.mockReset();
    enqueueWebhook.mockReset();
    productFindUnique.mockResolvedValue(null);
  });

  it("persists a new delivery and enqueues processing", async () => {
    create.mockResolvedValue({ id: "evt_1" });
    const { acceptCatalogWebhook } = await import("../../app/platform/webhook-events");
    const process = vi.fn(async () => "ok");
    const result = await acceptCatalogWebhook({
      shop: "demo.myshopify.com",
      topic: "PRODUCTS_UPDATE",
      webhookId: "delivery-1",
      payload: { id: 11, updated_at: "2026-08-15T12:00:00Z" },
      process,
    });
    expect(result.duplicate).toBe(false);
    expect(enqueueWebhook).toHaveBeenCalled();
  });

  it("does not enqueue a duplicate delivery id", async () => {
    create.mockRejectedValue(Object.assign(new Error("unique"), { code: "P2002" }));
    findUnique.mockResolvedValue({ id: "evt_1" });
    const { acceptCatalogWebhook } = await import("../../app/platform/webhook-events");
    const process = vi.fn(async () => "ok");
    const result = await acceptCatalogWebhook({
      shop: "demo.myshopify.com",
      topic: "PRODUCTS_UPDATE",
      webhookId: "delivery-1",
      payload: { id: 11 },
      process,
    });
    expect(result.duplicate).toBe(true);
    expect(enqueueWebhook).not.toHaveBeenCalled();
  });

  it("processes Shopify deliveries even when catalog fields match locally", async () => {
    create.mockResolvedValue({ id: "evt_echo" });
    productFindUnique.mockResolvedValue({
      snapshot: JSON.stringify({
        ...emptySnapshot(),
        title: "Case",
        handle: "case",
        vendor: "Acme",
        productType: "Case",
        tags: ["phone"],
        variants: [{ sku: "C1", barcode: "", price: 10, options: [] }],
      }),
    });
    const { acceptCatalogWebhook } = await import("../../app/platform/webhook-events");
    const process = vi.fn(async () => "ok");
    const result = await acceptCatalogWebhook({
      shop: "demo.myshopify.com",
      topic: "PRODUCTS_UPDATE",
      webhookId: "delivery-echo",
      payload: {
        id: 11,
        title: "Case",
        handle: "case",
        vendor: "Acme",
        product_type: "Case",
        status: "active",
        published_at: "2026-01-01T00:00:00Z",
        tags: "phone",
        variants: [{ sku: "C1", price: "10", barcode: "" }],
        updated_at: "2026-08-15T21:51:00Z",
      },
      process,
    });
    expect(result.duplicate).toBe(false);
    expect(enqueueWebhook).toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
  });

  it("clears queued webhook events", async () => {
    updateMany.mockResolvedValue({ count: 12 });
    const { clearQueuedWebhooks } = await import("../../app/platform/webhook-events");
    await expect(clearQueuedWebhooks("demo.myshopify.com")).resolves.toBe(12);
    expect(updateMany).toHaveBeenCalledWith({
      where: {
        shop: "demo.myshopify.com",
        status: { in: ["pending", "retrying", "processing"] },
      },
      data: {
        status: "discarded",
        processedAt: expect.any(Date),
        error: "Discarded by merchant",
        leaseToken: null,
        leaseExpiresAt: null,
      },
    });
  });
});
