import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import {
  AnthropicKeyError,
  QuotaExceededError,
  authenticateStoreKey,
  consumeAiUsage,
  masterAnthropicKey,
  refundAiUsage,
} from "../control/anthropic-keys.server";
import { assertServiceAllows } from "../control/service";
import { writeAudit } from "../control/audit";

const ANTHROPIC_MESSAGES = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2023-06-01";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  return jsonError("Method not allowed", "invalid_request_error", 405);
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }
  if (request.method !== "POST") {
    return jsonError("Method not allowed", "invalid_request_error", 405);
  }

  const master = masterAnthropicKey();
  if (!master) {
    return jsonError("Anthropic is not configured on this platform", "api_error", 503);
  }

  const presented = presentedKey(request);
  if (!presented) {
    return jsonError("Missing API key", "authentication_error", 401);
  }

  try {
    const storeKey = await authenticateStoreKey(presented);
    await assertServiceAllows(storeKey.shop, "jobs");
    await consumeAiUsage({ shop: storeKey.shop, keyId: storeKey.keyId, count: 1, costCents: 1 });

    const incoming = await request.text();
    let parsed: unknown = null;
    try {
      parsed = incoming ? JSON.parse(incoming) : {};
    } catch {
      await refundAiUsage({ shop: storeKey.shop, keyId: storeKey.keyId, count: 1, costCents: 1 });
      return jsonError("Request body must be JSON", "invalid_request_error", 400);
    }

    const upstream = await fetch(ANTHROPIC_MESSAGES, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": master,
        "anthropic-version": request.headers.get("anthropic-version") || ANTHROPIC_VERSION,
      },
      body: JSON.stringify(parsed ?? {}),
    });

    if (!upstream.ok) {
      await refundAiUsage({ shop: storeKey.shop, keyId: storeKey.keyId, count: 1, costCents: 1 });
    } else {
      await writeAudit({
        actorId: storeKey.shop,
        actor: `store-key ${storeKey.keyId}`,
        action: "anthropic_key_usage",
        shop: storeKey.shop,
        newValue: { keyId: storeKey.keyId, status: upstream.status },
      });
    }

    const payload = await upstream.arrayBuffer();
    const headers = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
    for (const [key, value] of Object.entries(corsHeaders())) headers.set(key, value);
    return new Response(payload, { status: upstream.status, headers });
  } catch (error) {
    if (error instanceof AnthropicKeyError) {
      return jsonError(error.message, error.code, error.status);
    }
    if (error instanceof QuotaExceededError) {
      return jsonError(error.message, error.code, 429, {
        window: error.window,
        remaining: error.remaining,
        reset_at: error.resetAt,
      });
    }
    const message = error instanceof Error ? error.message : "Request failed";
    if (message.startsWith("Service is") || message.includes("Trial") || message.includes("Subscription")) {
      return jsonError(message, "permission_error", 403);
    }
    return jsonError("Anthropic proxy failed", "api_error", 500);
  }
};

function presentedKey(request: Request): string | null {
  const header = request.headers.get("x-api-key")?.trim();
  if (header) return header;
  const authorization = request.headers.get("authorization")?.trim() ?? "";
  const bearer = authorization.match(/^Bearer\s+(.+)$/i);
  if (bearer?.[1]) return bearer[1].trim();
  return null;
}

function corsHeaders(): Record<string, string> {
  return {
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "content-type, x-api-key, authorization, anthropic-version",
    "access-control-allow-methods": "POST, OPTIONS",
  };
}

function jsonError(
  message: string,
  type: string,
  status: number,
  extra?: Record<string, unknown>,
) {
  return Response.json(
    { error: { type, message, ...extra } },
    { status, headers: corsHeaders() },
  );
}
