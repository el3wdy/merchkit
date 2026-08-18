import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { Form, redirect, useActionData, useLoaderData, useNavigation } from "react-router";
import {
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  FormLayout,
  InlineStack,
  Text,
  TextField,
} from "@shopify/polaris";
import {
  clientIp,
  commitControlSession,
  loadStaff,
  verifyPassword,
} from "../control/auth.server";
import { assertLoginAllowed, clearLoginFailures, recordFailedLogin } from "../control/login-throttle";
import { ensureControlSeed } from "../control/seed";
import prisma from "../db.server";
import { ControlRouteError } from "../control/polaris/RouteError";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await ensureControlSeed();
  const staff = await loadStaff(request);
  if (staff) throw redirect("/control");
  const next = new URL(request.url).searchParams.get("next") ?? "/control";
  return { error: null as string | null, next };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  await ensureControlSeed();
  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const next = String(form.get("next") ?? "/control");
  const key = `${email}:${clientIp(request) ?? "unknown"}`;
  await assertLoginAllowed(key);
  const staff = await prisma.staffUser.findUnique({ where: { email } });
  if (!staff || !staff.active || !verifyPassword(password, staff.passwordHash)) {
    await recordFailedLogin(key);
    return { error: "Invalid email or password" };
  }
  await clearLoginFailures(key);
  const cookie = await commitControlSession(request, { staffId: staff.id });
  const safeNext = next.startsWith("/control") ? next : "/control";
  throw redirect(safeNext, { headers: { "Set-Cookie": cookie } });
};

export default function ControlLogin() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const error = actionData?.error ?? loaderData.error;
  const submitting = navigation.state === "submitting";

  return (
    <Box
      background="bg-surface-secondary"
      minHeight="100dvh"
      padding="600"
      // Polaris has no full-page centered auth layout; this is layout, not a
      // restyled component.
      >
      <InlineStack align="center" blockAlign="center">
        <Box width="100%" maxWidth="26rem" paddingBlockStart="1200">
          <BlockStack gap="400">
            <BlockStack gap="100" inlineAlign="center">
              <Text as="h1" variant="headingLg">
                Merchkit
              </Text>
              <Text as="p" variant="bodyMd" tone="subdued">
                Staff sign-in
              </Text>
            </BlockStack>

            {error ? (
              <Banner title="Sign-in failed" tone="critical">
                <p>{error}</p>
              </Banner>
            ) : null}

            <Card>
              <Form method="post">
                <input type="hidden" name="next" value={loaderData.next} />
                <FormLayout>
                  <TextField
                    label="Email"
                    name="email"
                    type="email"
                    value={email}
                    onChange={setEmail}
                    autoComplete="username"
                    placeholder="you@merchkit.com"
                    requiredIndicator
                  />
                  <TextField
                    label="Password"
                    name="password"
                    type="password"
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                    requiredIndicator
                  />
                  <Button
                    submit
                    variant="primary"
                    fullWidth
                    loading={submitting}
                    disabled={!email || !password}
                  >
                    Sign in
                  </Button>
                </FormLayout>
              </Form>
            </Card>
          </BlockStack>
        </Box>
      </InlineStack>
    </Box>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
