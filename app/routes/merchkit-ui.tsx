import type { ReactNode } from "react";
import { useEffect } from "react";
import { useLocation, useNavigation } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { formatInteger, formatUtcStamp } from "../format";

export function productAdminHref(gid: string): string {
  const numeric = gid.split("/").pop();
  return `shopify://admin/products/${numeric ?? gid}`;
}

export function showOverlay(id: string) {
  const element = document.getElementById(id) as { showOverlay?: () => void } | null;
  element?.showOverlay?.();
}

export function hideOverlay(id: string) {
  const element = document.getElementById(id) as { hideOverlay?: () => void } | null;
  element?.hideOverlay?.();
}

export function submitForm(id: string, fields?: Record<string, string>) {
  const form = document.getElementById(id);
  if (!(form instanceof HTMLFormElement)) return;
  if (fields) {
    for (const [name, value] of Object.entries(fields)) {
      const input = form.elements.namedItem(name);
      if (input instanceof HTMLInputElement) input.value = value;
    }
  }
  form.requestSubmit();
}

/** True only while a POST/PUT/PATCH/DELETE is in flight — not GET navigations. */
export function useFormBusy() {
  const navigation = useNavigation();
  const method = navigation.formMethod?.toUpperCase();
  const mutating =
    navigation.state !== "idle" && method != null && method !== "GET";
  const currentIntent = String(navigation.formData?.get("intent") ?? "");
  return (intent?: string) => {
    if (!mutating) return false;
    if (intent == null) return true;
    return currentIntent === intent;
  };
}

/** Loader refresh on this page (filters, paging). False when leaving the page. */
export function useSamePageLoading() {
  const navigation = useNavigation();
  const location = useLocation();
  if (navigation.state === "idle") return false;
  const nextPath = navigation.location?.pathname ?? location.pathname;
  return nextPath === location.pathname;
}

export function formatCount(value: number | null | undefined): string {
  if (value == null) return "—";
  return formatInteger(value);
}

export function formatWhen(iso: string | Date | null | undefined): string {
  return formatUtcStamp(iso, "Never");
}

export function formatDuration(
  startedAt: string | null | undefined,
  finishedAt: string | null | undefined,
  nowIso?: string,
): string {
  if (!startedAt) return "—";
  const start = new Date(startedAt).getTime();
  const end = new Date(finishedAt ?? nowIso ?? startedAt).getTime();
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return "—";
  const seconds = Math.round((end - start) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

export function jobTone(
  status: string | undefined,
): "success" | "critical" | "info" | "warning" {
  switch (status) {
    case "success":
    case "completed":
      return "success";
    case "error":
    case "failed":
      return "critical";
    case "cancelled":
    case "paused":
      return "warning";
    case "running":
    case "pending":
    case "retrying":
    case "processing":
      return "info";
    default:
      return "warning";
  }
}

export function jobLabel(status: string | undefined): string {
  switch (status) {
    case "success":
      return "Completed";
    case "error":
      return "Failed";
    case "paused":
      return "Paused";
    case "cancelled":
      return "Stopped";
    case "running":
      return "Running";
    default:
      return "Not run";
  }
}

export function humanTopic(topic: string): string {
  const normalized = topic.toUpperCase().replace(/\//g, "_");
  switch (normalized) {
    case "PRODUCTS_CREATE":
      return "Product created";
    case "PRODUCTS_UPDATE":
      return "Product updated";
    case "PRODUCTS_DELETE":
      return "Product deleted";
    case "COLLECTIONS_CREATE":
      return "Collection created";
    case "COLLECTIONS_UPDATE":
      return "Collection updated";
    case "COLLECTIONS_DELETE":
      return "Collection deleted";
    default:
      return topic.replace(/_/g, " ").toLowerCase();
  }
}

export function humanType(type: string): string {
  switch (type) {
    case "similar":
      return "Similar";
    case "accessory":
      return "Accessory";
    case "compatible":
      return "Compatible";
    case "cross_sell":
      return "Goes with";
    case "alternative":
      return "Alternative";
    case "upgrade":
      return "Upgrade";
    case "multipack":
      return "Multipack";
    case "bundle":
      return "Bundle";
    default:
      return type.replace(/_/g, " ");
  }
}

export function parseProductGid(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("gid://")) return trimmed;
  if (/^\d+$/.test(trimmed)) return `gid://shopify/Product/${trimmed}`;
  return trimmed;
}

export function jobDisplayPercent(
  status: string | undefined,
  cursor: number | null | undefined,
): number | null {
  if (status !== "running" && status !== "paused") return null;
  if (cursor == null || !Number.isFinite(cursor)) return null;
  return cursor;
}

export function shopifyStatusLabel(status: string): string {
  switch (status.toUpperCase()) {
    case "ACTIVE":
      return "Active";
    case "DRAFT":
      return "Draft";
    case "ARCHIVED":
      return "Archived";
    case "DELETED":
      return "Deleted";
    default:
      return status;
  }
}

export function shopifyStatusTone(
  status: string,
): "success" | "info" | "warning" {
  switch (status.toUpperCase()) {
    case "ACTIVE":
      return "success";
    case "DRAFT":
      return "info";
    default:
      return "warning";
  }
}

export function featureLabel(featureId: string): string {
  switch (featureId) {
    case "catalog-sync":
      return "Catalog sync";
    case "related-products":
      return "Generate relationships";
    case "webhook-events":
      return "Webhook processing";
    default:
      return featureId.replace(/-/g, " ");
  }
}

export function useActionToast(actionData: { message?: string } | undefined) {
  const shopify = useAppBridge();
  useEffect(() => {
    if (actionData?.message) shopify.toast.show(actionData.message);
  }, [actionData, shopify]);
}

export function JobProgress({
  message,
  percent,
  paused,
  children,
}: {
  message?: string | null;
  percent?: number | null;
  paused?: boolean;
  children?: ReactNode;
}) {
  const value =
    percent != null && Number.isFinite(percent)
      ? Math.max(0, Math.min(100, Math.round(percent)))
      : null;
  return (
    <s-stack direction="block" gap="small-200">
      <s-paragraph>{message ?? (paused ? "Paused" : "Working…")}</s-paragraph>
      {value != null ? (
        <s-paragraph color="subdued">{value}% complete</s-paragraph>
      ) : null}
      <progress
        className={value == null ? "job-progress job-progress--indeterminate" : "job-progress"}
        max={100}
        value={value ?? undefined}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value ?? undefined}
      />
      {children ? (
        <s-stack direction="inline" gap="small-200">
          {children}
        </s-stack>
      ) : null}
    </s-stack>
  );
}

export function ProductCell({
  href,
  title,
  subtitle,
  imageUrl,
}: {
  href?: string;
  title: string;
  subtitle?: string;
  imageUrl?: string | null;
}) {
  return (
    <s-stack direction="inline" gap="small-200" alignItems="center">
      {imageUrl ? <s-thumbnail src={imageUrl} alt={title} size="small" /> : null}
      <s-stack direction="block" gap="small-200">
        {href ? (
          <s-link href={href}>{title}</s-link>
        ) : (
          <s-text type="strong">{title}</s-text>
        )}
        {subtitle ? <s-paragraph color="subdued">{subtitle}</s-paragraph> : null}
      </s-stack>
    </s-stack>
  );
}

export function EmptyState({
  heading,
  children,
  primaryAction,
  secondaryAction,
}: {
  heading: string;
  children: ReactNode;
  primaryAction?: ReactNode;
  secondaryAction?: ReactNode;
}) {
  return (
    <s-section accessibilityLabel={heading}>
      <s-grid gap="base" justifyItems="center" paddingBlock="large-400">
        <s-box maxInlineSize="200px" maxBlockSize="200px">
          <s-image
            aspectRatio="1/0.5"
            src="https://cdn.shopify.com/static/images/polaris/patterns/callout.png"
            alt=""
          />
        </s-box>
        <s-grid justifyItems="center" maxInlineSize="450px" gap="base">
          <s-stack alignItems="center">
            <s-heading>{heading}</s-heading>
            <s-paragraph>{children}</s-paragraph>
          </s-stack>
          {primaryAction || secondaryAction ? (
            <s-button-group>
              {secondaryAction}
              {primaryAction}
            </s-button-group>
          ) : null}
        </s-grid>
      </s-grid>
    </s-section>
  );
}

export function OverflowMenu({
  id,
  label,
  children,
}: {
  id: string;
  label: string;
  children: ReactNode;
}) {
  return (
    <>
      <s-button
        commandFor={id}
        icon="menu-vertical"
        variant="tertiary"
        accessibilityLabel={label}
        type="button"
      />
      <s-menu id={id} accessibilityLabel={label}>
        {children}
      </s-menu>
    </>
  );
}
