import { forwardRef, type HTMLProps, type ReactNode } from "react";
import { Link } from "react-router";
import { AppProvider } from "@shopify/polaris";
import type { LinkLikeComponent } from "@shopify/polaris/build/ts/src/utilities/link";
import enTranslations from "@shopify/polaris/locales/en.json";

type PolarisLinkProps = HTMLProps<HTMLAnchorElement> & {
  url: string;
  external?: boolean;
};

const EXTERNAL_URL = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i;

/**
 * Bridges every Polaris link to React Router so navigation inside the console
 * stays client-side. External links fall through to a plain anchor.
 */
const PolarisLink = forwardRef<HTMLAnchorElement, PolarisLinkProps>(
  function PolarisLink({ children, url, external, target, ...rest }, ref) {
    const domProps = { ...rest } as typeof rest & { as?: unknown };
    delete domProps.as;
    const isExternal =
      Boolean(external) || target === "_blank" || EXTERNAL_URL.test(url);

    if (isExternal) {
      return (
        <a
          ref={ref}
          href={url}
          target={target ?? "_blank"}
          rel="noopener noreferrer"
          {...domProps}
        >
          {children}
        </a>
      );
    }

    return (
      <Link ref={ref} to={url} {...domProps}>
        {children}
      </Link>
    );
  },
) as LinkLikeComponent;

/** Polaris root for the control console. */
export function ControlPolarisProvider({ children }: { children: ReactNode }) {
  return (
    <AppProvider i18n={enTranslations} linkComponent={PolarisLink}>
      {children}
    </AppProvider>
  );
}
