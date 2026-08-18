import { adminGraphql } from "./graphql";
import type { AdminClient, MetafieldDefinitionInput } from "./types";

const CREATE_DEFINITION = `#graphql
  mutation MerchkitCreateMetafieldDefinition($definition: MetafieldDefinitionInput!) {
    metafieldDefinitionCreate(definition: $definition) {
      createdDefinition {
        id
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

const SET_METAFIELDS = `#graphql
  mutation MerchkitMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
      }
      userErrors {
        field
        message
      }
    }
  }
`;

const TAKEN_CODES = new Set(["TAKEN", "UNSTRUCTURED_ALREADY_EXISTS"]);

export async function ensureMetafieldDefinitions(
  admin: AdminClient,
  definitions: MetafieldDefinitionInput[],
): Promise<void> {
  for (const definition of definitions) {
    const data = await adminGraphql<{
      metafieldDefinitionCreate: {
        userErrors: { message: string; code?: string }[];
      };
    }>(admin, CREATE_DEFINITION, {
      definition: {
        name: definition.name,
        namespace: definition.namespace,
        key: definition.key,
        type: definition.type,
        ownerType: definition.ownerType,
        description: definition.description,
        access: {
          storefront: "PUBLIC_READ",
        },
      },
    });

    const errors = data.metafieldDefinitionCreate.userErrors;
    const blocking = errors.filter(
      (error) => !TAKEN_CODES.has(error.code ?? "") && !/already/i.test(error.message),
    );
    if (blocking.length) {
      throw new Error(
        `Metafield ${definition.namespace}.${definition.key}: ${blocking
          .map((error) => error.message)
          .join("; ")}`,
      );
    }
  }
}

export type MetafieldSetInput = {
  ownerId: string;
  namespace: string;
  key: string;
  type: string;
  value: string;
};

export async function setMetafields(
  admin: AdminClient,
  metafields: MetafieldSetInput[],
  onProgress?: (done: number, total: number) => Promise<void>,
  options?: {
    startAt?: number;
    shouldAbort?: () => Promise<void>;
  },
): Promise<void> {
  const batchSize = 25;
  const startAt = Math.max(0, Math.floor((options?.startAt ?? 0) / batchSize) * batchSize);
  for (let index = startAt; index < metafields.length; index += batchSize) {
    await options?.shouldAbort?.();
    const batch = metafields.slice(index, index + batchSize);
    const data = await adminGraphql<{
      metafieldsSet: { userErrors: { message: string }[] };
    }>(admin, SET_METAFIELDS, { metafields: batch });

    if (data.metafieldsSet.userErrors.length) {
      throw new Error(
        data.metafieldsSet.userErrors.map((error) => error.message).join("; "),
      );
    }

    const done = Math.min(index + batchSize, metafields.length);
    if (onProgress && (done === metafields.length || done % 25 === 0 || index === startAt)) {
      await onProgress(done, metafields.length);
    }
  }
}
