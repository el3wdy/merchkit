import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  aiAllowanceSnapshot,
  createStoreKey,
  listStoreKeys,
  parseKeyLimits,
  revokeStoreKey,
  rotateStoreKey,
  setStoreKeyStatus,
  updateStoreKeyLimits,
} from "../control/anthropic-keys.server";
import { actionError } from "../control/service";
import { useActionToast } from "./merchkit-ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const [keys, allowance] = await Promise.all([
    listStoreKeys(session.shop),
    aiAllowanceSnapshot(session.shop),
  ]);
  return { keys, allowance, shop: session.shop };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const actor = `merchant <${session.shop}>`;
  try {
    if (intent === "create_anthropic_key") {
      const created = await createStoreKey({
        shop: session.shop,
        name: String(form.get("name") ?? ""),
        ...parseKeyLimits(form),
        actor,
      });
      return {
        ok: true,
        message: "API key created. Copy it now — it will not be shown again.",
        plaintextKey: created.plaintext,
      };
    }
    if (intent === "update_anthropic_key_limits") {
      await updateStoreKeyLimits({
        shop: session.shop,
        keyId: String(form.get("keyId") ?? ""),
        ...parseKeyLimits(form),
        actor,
      });
      return { ok: true, message: "API key limits saved" };
    }
    if (intent === "disable_anthropic_key") {
      await setStoreKeyStatus({
        shop: session.shop,
        keyId: String(form.get("keyId") ?? ""),
        status: "disabled",
        actor,
      });
      return { ok: true, message: "API key disabled" };
    }
    if (intent === "enable_anthropic_key") {
      await setStoreKeyStatus({
        shop: session.shop,
        keyId: String(form.get("keyId") ?? ""),
        status: "active",
        actor,
      });
      return { ok: true, message: "API key enabled" };
    }
    if (intent === "revoke_anthropic_key") {
      await revokeStoreKey({
        shop: session.shop,
        keyId: String(form.get("keyId") ?? ""),
        actor,
      });
      return { ok: true, message: "API key revoked. Usage history was kept." };
    }
    if (intent === "rotate_anthropic_key") {
      const rotated = await rotateStoreKey({
        shop: session.shop,
        keyId: String(form.get("keyId") ?? ""),
        actor,
      });
      return {
        ok: true,
        message: "API key rotated. Copy the new secret now — it will not be shown again.",
        plaintextKey: rotated.plaintext,
      };
    }
    return { ok: false, message: "Unknown action" };
  } catch (error) {
    return actionError(error);
  }
};

export default function AiKeysPage() {
  const { keys, allowance } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  useActionToast(actionData);

  return (
    <s-page heading="Anthropic API keys">
      <s-section heading="Allowance">
        <s-paragraph>
          Used this month: {allowance.monthlyUsed}
          {allowance.monthlyLimit == null ? "" : ` / ${allowance.monthlyLimit}`}. Remaining:{" "}
          {allowance.monthlyRemaining == null ? "Unlimited" : allowance.monthlyRemaining}. Resets{" "}
          {allowance.monthlyResetsAt}. Used today: {allowance.dailyUsed}
          {allowance.dailyLimit == null ? "" : ` / ${allowance.dailyLimit}`}. Daily remaining:{" "}
          {allowance.dailyRemaining == null ? "No daily cap" : allowance.dailyRemaining}. Daily reset{" "}
          {allowance.dailyResetsAt}. Free allowance: {allowance.freeAllowance}.
        </s-paragraph>
        <s-paragraph>
          These keys proxy to Merchkit’s Anthropic integration. The platform credential is never shown. Extra keys cannot exceed your plan cap.
        </s-paragraph>
      </s-section>

      {actionData && "plaintextKey" in actionData && actionData.plaintextKey ? (
        <s-section heading="Copy this key now">
          <s-banner tone="warning">
            Merchkit will not show this secret again. Send it as x-api-key to /api/anthropic/v1/messages.
          </s-banner>
          <s-box padding="base">
            <code>{actionData.plaintextKey}</code>
          </s-box>
        </s-section>
      ) : null}

      <s-section heading="Create a key">
        <Form method="post">
          <input type="hidden" name="intent" value="create_anthropic_key" />
          <s-text-field label="Name" name="name" value="Storefront" />
          <s-text-field label="Monthly key limit" name="monthlyLimit" />
          <s-text-field label="Daily key limit" name="dailyLimit" />
          <s-button type="submit" variant="primary">
            Create key
          </s-button>
        </Form>
      </s-section>

      <s-section heading="Keys">
        {keys.length === 0 ? (
          <s-paragraph>No keys yet.</s-paragraph>
        ) : (
          keys.map((key) => (
            <s-box key={key.id} padding="base" border="base" borderRadius="base">
              <s-stack direction="block" gap="small">
                <s-heading>{key.name}</s-heading>
                <s-paragraph>
                  {key.keyPrefix} · {key.status} · month {key.monthlyUsed}
                  {key.monthlyLimit == null ? "" : `/${key.monthlyLimit}`} · day {key.dailyUsed}
                  {key.dailyLimit == null ? "" : `/${key.dailyLimit}`}
                </s-paragraph>
                {key.status !== "revoked" ? (
                  <s-stack direction="block" gap="small">
                    <Form method="post">
                      <input type="hidden" name="intent" value="update_anthropic_key_limits" />
                      <input type="hidden" name="keyId" value={key.id} />
                      <s-text-field
                        label="Monthly key limit"
                        name="monthlyLimit"
                        value={key.monthlyLimit == null ? "" : String(key.monthlyLimit)}
                      />
                      <s-text-field
                        label="Daily key limit"
                        name="dailyLimit"
                        value={key.dailyLimit == null ? "" : String(key.dailyLimit)}
                      />
                      <s-button type="submit">Save limits</s-button>
                    </Form>
                    <s-stack direction="inline" gap="small">
                    <Form method="post">
                      <input type="hidden" name="intent" value={key.status === "active" ? "disable_anthropic_key" : "enable_anthropic_key"} />
                      <input type="hidden" name="keyId" value={key.id} />
                      <s-button type="submit">{key.status === "active" ? "Disable" : "Enable"}</s-button>
                    </Form>
                    <Form method="post">
                      <input type="hidden" name="intent" value="rotate_anthropic_key" />
                      <input type="hidden" name="keyId" value={key.id} />
                      <s-button type="submit">Rotate</s-button>
                    </Form>
                    <Form method="post">
                      <input type="hidden" name="intent" value="revoke_anthropic_key" />
                      <input type="hidden" name="keyId" value={key.id} />
                      <s-button type="submit" tone="critical">
                        Revoke
                      </s-button>
                    </Form>
                    </s-stack>
                  </s-stack>
                ) : null}
              </s-stack>
            </s-box>
          ))
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => boundary.headers(headersArgs);
