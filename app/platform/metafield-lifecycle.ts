import { adminGraphql } from "./graphql";
import type { AdminClient } from "./types";
import prisma from "../db.server";
import {
  MERCHKIT_NAMESPACE,
  relatedMetafieldDefinitions,
} from "../features/related-products/definitions";

const DELETE_DEFINITION = `#graphql
  mutation MerchkitDeleteMetafieldDefinition($id: ID!, $deleteAllAssociatedMetafields: Boolean!) {
    metafieldDefinitionDelete(id: $id, deleteAllAssociatedMetafields: $deleteAllAssociatedMetafields) {
      deletedDefinitionId
      userErrors { field message }
    }
  }
`;

const LIST_DEFINITIONS = `#graphql
  query MerchkitMetafieldDefinitions($ownerType: MetafieldOwnerType!) {
    metafieldDefinitions(first: 50, ownerType: $ownerType) {
            nodes {
              id
              namespace
              key
              name
            }
    }
  }
`;

export async function recordManagedMetafields(shop: string): Promise<void> {
  for (const definition of relatedMetafieldDefinitions) {
    await prisma.managedMetafield.upsert({
      where: {
        shop_namespace_key_ownerType: {
          shop,
          namespace: definition.namespace,
          key: definition.key,
          ownerType: definition.ownerType,
        },
      },
      create: {
        shop,
        namespace: definition.namespace,
        key: definition.key,
        ownerType: definition.ownerType,
      },
      update: {},
    });
  }
}

export async function listManagedMetafields(shop: string) {
  return prisma.managedMetafield.findMany({ where: { shop } });
}

export async function listRemoteDefinitions(
  admin: AdminClient,
  ownerType: "PRODUCT" | "COLLECTION",
) {
  const data = await adminGraphql<{
    metafieldDefinitions: {
      nodes: {
        id: string;
        namespace: string;
        key: string;
        name: string;
        metafieldsCount?: number | null;
      }[];
    };
  }>(admin, LIST_DEFINITIONS, { ownerType });
  return data.metafieldDefinitions.nodes;
}

export function isManaged(
  shopNamespace: string,
  key: string,
  managed: { namespace: string; key: string }[],
): boolean {
  if (shopNamespace === MERCHKIT_NAMESPACE) return true;
  return managed.some((item) => item.namespace === shopNamespace && item.key === key);
}

export async function deleteManagedDefinition(
  admin: AdminClient,
  shop: string,
  definitionId: string,
  namespace: string,
  key: string,
  ownerType: string,
  deleteValues: boolean,
): Promise<void> {
  const managed = await prisma.managedMetafield.findFirst({
    where: { shop, namespace, key, ownerType },
  });
  if (!managed && namespace !== MERCHKIT_NAMESPACE) {
    throw new Error("Refusing to delete a metafield Merchkit does not manage");
  }
  const data = await adminGraphql<{
    metafieldDefinitionDelete: { userErrors: { message: string }[] };
  }>(admin, DELETE_DEFINITION, {
    id: definitionId,
    deleteAllAssociatedMetafields: deleteValues,
  });
  if (data.metafieldDefinitionDelete.userErrors.length) {
    throw new Error(
      data.metafieldDefinitionDelete.userErrors.map((error) => error.message).join("; "),
    );
  }
  await prisma.managedMetafield.deleteMany({
    where: { shop, namespace, key, ownerType },
  });
}
