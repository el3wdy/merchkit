import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { redirect, useLoaderData } from "react-router";

import { login } from "../../shopify.server";
import { loadPlatformSettings } from "../../control/config";
import { loadStaff } from "../../control/auth.server";
import { InstallForm } from "./install-form";
import styles from "./styles.module.css";

export const meta: MetaFunction = () => [
  { title: "Merchkit — Related products for any Shopify store" },
  {
    name: "description",
    content:
      "Install Merchkit on any Shopify store. It ranks related products, writes metafields, and any theme can render them.",
  },
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);

  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`);
  }

  const staff = await loadStaff(request);
  if (staff) throw redirect("/control");

  const settings = await loadPlatformSettings();
  return {
    showForm: Boolean(login) && settings.acceptingNewInstallations,
    registrationsClosed: !settings.acceptingNewInstallations,
  };
};

const productLiquid = `{% assign related = product.metafields.custom.related_products.value %}
{% if related != blank %}
  {% for item in related %}
    <a href="{{ item.url }}">{{ item.title }}</a>
  {% endfor %}
{% endif %}`;

const collectionLiquid = `{% assign related = collection.metafields.custom.related_collections.value %}
{% if related != blank %}
  {% for item in related %}
    <a href="{{ item.url }}">{{ item.title }}</a>
  {% endfor %}
{% endif %}`;

function ChartIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 17l6-6 4 4 8-8" />
      <path d="M17 7h4v4" />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 018 0v4" />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12.22 2h-.44a2 2 0 00-2 2v.18a2 2 0 01-1 1.73l-.43.25a2 2 0 01-2 0l-.15-.08a2 2 0 00-2.73.73l-.22.38a2 2 0 00.73 2.73l.15.1a2 2 0 011 1.72v.51a2 2 0 01-1 1.74l-.15.09a2 2 0 00-.73 2.73l.22.38a2 2 0 002.73.73l.15-.08a2 2 0 012 0l.43.25a2 2 0 011 1.73V20a2 2 0 002 2h.44a2 2 0 002-2v-.18a2 2 0 011-1.73l.43-.25a2 2 0 012 0l.15.08a2 2 0 002.73-.73l.22-.39a2 2 0 00-.73-2.73l-.15-.08a2 2 0 01-1-1.74v-.5a2 2 0 011-1.74l.15-.09a2 2 0 00.73-2.73l-.22-.38a2 2 0 00-2.73-.73l-.15.08a2 2 0 01-2 0l-.43-.25a2 2 0 01-1-1.73V4a2 2 0 00-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function Landing() {
  const { showForm, registrationsClosed } = useLoaderData<typeof loader>();

  return (
    <div className={styles.page}>
      <a className={styles.skip} href="#install">
        Skip to install
      </a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a className={styles.logo} href="/">
            Merchkit
          </a>
          <a className={styles.headerLink} href="#how">
            How it works
          </a>
          <a className={styles.headerLink} href="#integrate">
            Theme setup
          </a>
          <a className={styles.headerCta} href="#install">
            Install
          </a>
        </div>
      </header>

      <main>
        <section className={`${styles.hero} ${styles.heroBg}`} id="install">
          <div className={styles.heroLeft}>
            <p className={styles.eyebrow}>Shopify app</p>
            <h1 className={styles.heading}>
              Related products for{" "}
              <span className={styles.headingAccent}>any Shopify store</span>
            </h1>
            <p className={styles.lead}>
              Merchkit scores the catalog from collections, type, vendor, tags,
              price, and stock. It writes the result to metafields. Your theme
              — any theme — shows them on product and collection pages.
            </p>
            {showForm ? <InstallForm /> : null}
            {registrationsClosed ? (
              <p className={styles.hint} role="status">
                New installations are temporarily unavailable. Existing stores can still sign in from Shopify admin.
              </p>
            ) : null}
          </div>

          <div className={styles.heroRight}>
            <div className={styles.appPreview}>
              <div className={styles.previewBar}>
                <span className={`${styles.previewDot} ${styles.dotRed}`} />
                <span className={`${styles.previewDot} ${styles.dotYellow}`} />
                <span className={`${styles.previewDot} ${styles.dotGreen}`} />
              </div>
              <div className={styles.previewTitle}>Related products</div>
              <div className={styles.previewRow}>
                <div className={styles.previewSwatch} />
                <div className={styles.previewText}>
                  <div className={styles.previewName}>Classic tee</div>
                  <div className={styles.previewMeta}>
                    Same collection + type
                  </div>
                </div>
                <span className={styles.previewScore}>92%</span>
              </div>
              <div className={styles.previewRow}>
                <div className={styles.previewSwatch} />
                <div className={styles.previewText}>
                  <div className={styles.previewName}>Slim polo</div>
                  <div className={styles.previewMeta}>
                    Same vendor + price
                  </div>
                </div>
                <span className={styles.previewScore}>87%</span>
              </div>
              <div className={styles.previewRow}>
                <div className={styles.previewSwatch} />
                <div className={styles.previewText}>
                  <div className={styles.previewName}>Cotton crew</div>
                  <div className={styles.previewMeta}>Shared tags</div>
                </div>
                <span className={styles.previewScore}>81%</span>
              </div>
            </div>

            <span className={`${styles.floatingTag} ${styles.tagOne}`}>
              Metafield-powered
            </span>
            <span className={`${styles.floatingTag} ${styles.tagTwo}`}>
              Auto-ranked
            </span>
          </div>
        </section>

        <section
          className={styles.section}
          id="how"
          aria-labelledby="how-heading"
        >
          <h2 id="how-heading" className={styles.sectionTitle}>
            How any store connects
          </h2>
          <ol className={styles.timeline}>
            <li className={styles.step}>
              <span className={styles.stepCircle}>1</span>
              <h3>Install on the shop</h3>
              <p>
                Enter the myshopify.com domain. Shopify asks the merchant to
                approve product access. Merchkit then creates the metafield
                definitions on that shop.
              </p>
            </li>
            <li className={`${styles.step} ${styles.stepMid}`}>
              <span className={styles.stepCircle}>2</span>
              <h3>Rebuild the catalog</h3>
              <p>
                Open Merchkit in Shopify admin and run Rebuild. Each product
                gets a ranked related list. Collection pages get related
                collections.
              </p>
            </li>
            <li className={`${styles.step} ${styles.stepEnd}`}>
              <span className={styles.stepCircle}>3</span>
              <h3>Read the metafields in the theme</h3>
              <p>
                Point product recommendations and collection lists at
                custom.related_products and custom.related_collections. The
                storefront never calls Merchkit.
              </p>
            </li>
          </ol>
        </section>

        <section
          className={styles.section}
          id="integrate"
          aria-labelledby="integrate-heading"
        >
          <h2 id="integrate-heading" className={styles.sectionTitle}>
            Theme integration
          </h2>
          <p className={styles.sectionLead}>
            After a rebuild, any Liquid theme can render the lists. Add the
            metafields to the product recommendations section and to a
            collection list on collection templates.
          </p>

          <div className={styles.fields}>
            <article className={styles.field}>
              <h3>Product page</h3>
              <p>
                <code>custom.related_products</code>
              </p>
              <p>list.product_reference</p>
            </article>
            <article className={styles.field}>
              <h3>Collection page</h3>
              <p>
                <code>custom.related_collections</code>
              </p>
              <p>list.collection_reference</p>
            </article>
            <article className={styles.field}>
              <h3>Optional lock</h3>
              <p>
                <code>custom.related_products_locked</code>
              </p>
              <p>boolean — skip overwrite on that product</p>
            </article>
          </div>

          <div className={styles.codeGrid}>
            <figure className={styles.codeBlock}>
              <figcaption>Product template</figcaption>
              <pre>
                <code>{productLiquid}</code>
              </pre>
            </figure>
            <figure className={styles.codeBlock}>
              <figcaption>Collection template</figcaption>
              <pre>
                <code>{collectionLiquid}</code>
              </pre>
            </figure>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="control-heading">
          <h2 id="control-heading" className={styles.sectionTitle}>
            Merchant control
          </h2>
          <ul className={styles.features}>
            <li className={styles.featureCard}>
              <div className={styles.featureIcon}>
                <ChartIcon />
              </div>
              <h3>Automatic ranking</h3>
              <p>
                Shared primary collection, extra collections, type, vendor,
                important tags, similar price, and out-of-stock penalty.
              </p>
            </li>
            <li className={styles.featureCard}>
              <div className={styles.featureIcon}>
                <LockIcon />
              </div>
              <h3>Locks</h3>
              <p>
                Set the lock metafield on a product or collection and Merchkit
                will not overwrite that list.
              </p>
            </li>
            <li className={styles.featureCard}>
              <div className={styles.featureIcon}>
                <SettingsIcon />
              </div>
              <h3>Per-store settings</h3>
              <p>
                Weights, excluded collections, and list size are saved on that
                shop only. One install does not affect another store.
              </p>
            </li>
          </ul>
        </section>

        <section className={styles.ctaBand} aria-labelledby="cta-heading">
          <div className={styles.ctaBandInner}>
            <div>
              <h2 id="cta-heading">Install on any Shopify store</h2>
              <p>
                After install, open Apps → Merchkit in that shop&apos;s admin to
                rebuild and confirm metafields.
              </p>
            </div>
            <a className={styles.ctaButton} href="#install">
              Enter shop domain
            </a>
          </div>
        </section>
      </main>

      <footer className={styles.footer}>
        <p>Merchkit writes metafields. The theme decides how they look.</p>
      </footer>
    </div>
  );
}
