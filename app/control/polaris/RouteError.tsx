import { isRouteErrorResponse, useRouteError } from "react-router";
import { EmptyState, Page, Text, BlockStack } from "@shopify/polaris";
import { EMPTY_STATE_IMAGE } from "./states";

type ErrorCopy = { title: string; message: string; showHome: boolean };

function describe(error: unknown): ErrorCopy {
  if (isRouteErrorResponse(error)) {
    if (error.status === 404) {
      return {
        title: "Page not found",
        message:
          typeof error.data === "string" && error.data
            ? error.data
            : "The page you are looking for does not exist or has been moved.",
        showHome: true,
      };
    }
    if (error.status === 403) {
      return {
        title: "You do not have access to this page",
        message:
          "Your role is missing the permission this page requires. Ask an administrator to grant it.",
        showHome: true,
      };
    }
    return {
      title: `Something went wrong (${error.status})`,
      message:
        typeof error.data === "string" && error.data
          ? error.data
          : "The request could not be completed. Try again in a moment.",
      showHome: true,
    };
  }
  return {
    title: "Something went wrong",
    message:
      "An unexpected error occurred while loading this page. Try again, and if the problem continues check the job and webhook logs.",
    showHome: true,
  };
}

/**
 * Shared control ErrorBoundary. Renders inside the shell's `Frame`, so the
 * navigation stays available and an operator can keep working.
 */
export function ControlRouteError() {
  const error = useRouteError();
  const { title, message, showHome } = describe(error);

  return (
    <Page>
      <EmptyState
        heading={title}
        image={EMPTY_STATE_IMAGE}
        action={showHome ? { content: "Go to Home", url: "/control" } : undefined}
        secondaryAction={{ content: "View stores", url: "/control/stores" }}
      >
        <BlockStack gap="200">
          <Text as="p" variant="bodyMd">
            {message}
          </Text>
        </BlockStack>
      </EmptyState>
    </Page>
  );
}
