import { Form } from "react-router";

import styles from "./styles.module.css";

export function InstallForm({
  error,
  submitLabel = "Install on your store",
  action = "/auth/login",
}: {
  error?: string;
  submitLabel?: string;
  action?: string;
}) {
  return (
    <Form className={styles.form} method="post" action={action}>
      <label className={styles.label} htmlFor="shop">
        Shop domain
        <input
          id="shop"
          className={styles.input}
          type="text"
          name="shop"
          placeholder="your-store.myshopify.com"
          autoComplete="on"
          inputMode="url"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "shop-error" : "shop-hint"}
        />
      </label>
      <button className={styles.button} type="submit">
        {submitLabel}
      </button>
      {error ? (
        <p id="shop-error" className={styles.error} role="alert">
          {error}
        </p>
      ) : (
        <p id="shop-hint" className={styles.hint}>
          Use the myshopify.com domain. You will approve access in Shopify admin.
        </p>
      )}
    </Form>
  );
}
