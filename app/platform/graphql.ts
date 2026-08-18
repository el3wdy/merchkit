import type { AdminClient } from "./types";
import { formatUnknownError } from "./errors";

export async function adminGraphql<T>(
  admin: AdminClient,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  let response: Response;
  try {
    response = await admin.graphql(query, { variables });
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error(await formatUnknownError(error));
  }

  if (!response.ok) {
    throw new Error(await formatUnknownError(response));
  }

  const json = (await response.json()) as {
    data?: T;
    errors?: { message: string }[];
  };

  if (json.errors?.length) {
    throw new Error(json.errors.map((error) => error.message).join("; "));
  }

  if (!json.data) {
    throw new Error("Admin GraphQL returned no data");
  }

  return json.data;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
