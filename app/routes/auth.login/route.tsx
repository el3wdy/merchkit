import { useActionData, useLoaderData } from "react-router";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "react-router";

import { login } from "../../shopify.server";
import { InstallForm } from "../_index/install-form";
import styles from "../_index/styles.module.css";
import { loginErrorMessage } from "./error.server";
import { assertInstallationAllowed, RegistrationClosedError } from "../../control/accounts";
import { loadPlatformSettings } from "../../control/config";

export const meta: MetaFunction = () => [
  { title: "Install Merchkit" },
  {
    name: "description",
    content: "Enter your Shopify shop domain to install Merchkit.",
  },
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const errors = loginErrorMessage(await login(request));
  const settings = await loadPlatformSettings();
  return {
    errors,
    registrationsClosed: !settings.acceptingNewInstallations,
    allowReinstallsWhenClosed: settings.allowReinstallsWhenClosed,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.clone().formData();
  const shop = String(form.get("shop") ?? "").trim().toLowerCase();
  try {
    await assertInstallationAllowed(shop);
  } catch (error) {
    if (error instanceof RegistrationClosedError) {
      return { errors: { shop: error.message } };
    }
    throw error;
  }
  const errors = loginErrorMessage(await login(request));
  return { errors };
};

export default function Auth() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const { errors } = actionData || loaderData;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.logo} href="/">
            Merchkit
          </a>
          <a className={styles.headerLink} href="/#integrate">
            Theme setup
          </a>
        </div>
      </header>
      <main className={styles.loginCard}>
        <p className={styles.eyebrow}>Any Shopify store</p>
        <h1>Install Merchkit</h1>
        <p className={styles.sectionLead}>
          Enter the shop domain. Shopify will ask that store to approve access,
          then open Merchkit in the admin.
        </p>
        {loaderData.registrationsClosed ? (
          <p className={styles.sectionLead} role="status">
            New installations are temporarily unavailable. {loaderData.allowReinstallsWhenClosed
              ? "Previously approved stores can enter their domain below to reconnect."
              : "Reinstalls are also temporarily unavailable."}
          </p>
        ) : null}
        {!loaderData.registrationsClosed || loaderData.allowReinstallsWhenClosed ? (
          <InstallForm
            action="/auth/login"
            error={errors.shop}
            submitLabel={loaderData.registrationsClosed ? "Reconnect store" : "Continue"}
          />
        ) : null}
      </main>
    </div>
  );
}
