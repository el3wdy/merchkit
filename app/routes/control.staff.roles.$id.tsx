import { useEffect, useMemo, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import {
  Badge,
  BlockStack,
  Card,
  ContextualSaveBar,
  IndexTable,
  Layout,
  Link as PolarisLink,
  Page,
  Text,
  TextField,
} from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { ALL_CAPABILITIES, parseCapabilities, type Capability } from "../control/capabilities";
import { roleCategory } from "../control/staff-permissions";
import { PermissionEditor } from "../control/staff/PermissionEditor";
import {
  ConfirmAction,
  useActionToast,
} from "../control/polaris";
import { staffRouteAction } from "../control/staff-actions.server";
import { ControlRouteError } from "../control/polaris/RouteError";

export const action = staffRouteAction;

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_manage_staff");
  const role = await prisma.role.findUnique({
    where: { id: params.id ?? "" },
    include: {
      staff: {
        select: {
          id: true,
          name: true,
          email: true,
          active: true,
          createdAt: true,
        },
        orderBy: { name: "asc" },
      },
    },
  });
  if (!role) throw new Response("Role not found", { status: 404 });
  return {
    role: {
      id: role.id,
      name: role.name,
      capabilitiesJson: role.capabilitiesJson,
    },
    users: role.staff,
  };
};

export default function RoleDetailPage() {
  const { role, users } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ ok: boolean; message: string }>();
  const navigation = useNavigation();
  const submit = useSubmit();
  useActionToast(actionData);

  const saved = useMemo(
    () => parseCapabilities(role.capabilitiesJson),
    [role.capabilitiesJson],
  );
  const [name, setName] = useState(role.name);
  const [selected, setSelected] = useState<Capability[]>(saved);
  useEffect(() => {
    setName(role.name);
    setSelected(saved);
  }, [role.name, saved]);
  const saving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" &&
      navigation.formMethod != null &&
      navigation.formMethod.toUpperCase() !== "GET");
  const dirty =
    name.trim() !== role.name ||
    selected.length !== saved.length ||
    selected.some((capability) => !saved.includes(capability));
  const category = roleCategory(selected);
  const canDelete = users.length === 0;

  const discard = () => {
    setName(role.name);
    setSelected(saved);
  };

  const save = () => {
    const data = new FormData();
    data.set("intent", "save_role");
    data.set("id", role.id);
    data.set("name", name.trim());
    for (const capability of selected) data.set(capability, "on");
    submit(data, { method: "post" });
  };

  return (
    <Page fullWidth
      backAction={{ content: "Roles", url: "/control/staff/roles" }}
      title={role.name}
      subtitle={`${category.label}${
        category.label === "Custom" ? ` · ${category.groups.join(", ")}` : ""
      }`}
      titleMetadata={
        <Badge
          tone={selected.length === ALL_CAPABILITIES.length ? "warning" : undefined}
        >
          {`${selected.length} of ${ALL_CAPABILITIES.length} permissions`}
        </Badge>
      }
      secondaryActions={
        canDelete
          ? undefined
          : [{ content: "View users", url: "/control/staff" }]
      }
    >
      {dirty ? (
        <ContextualSaveBar
          message="Unsaved changes"
          saveAction={{
            content: "Save",
            onAction: save,
            loading: saving,
            disabled: !name.trim(),
          }}
          discardAction={{
            content: "Discard",
            onAction: discard,
            discardConfirmationModal: true,
          }}
        />
      ) : null}

      <Layout>
        <Layout.Section>
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="400">
                <Text as="h2" variant="headingMd">
                  Role
                </Text>
                <TextField
                  label="Name"
                  value={name}
                  onChange={setName}
                  autoComplete="off"
                  requiredIndicator
                  error={name.trim() ? undefined : "Enter a role name"}
                />
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="400">
                <BlockStack gap="100">
                  <Text as="h2" variant="headingMd">
                    Permissions
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    Grouped the same way Shopify Admin groups staff permissions.
                    Search, select all, and expand a category to grant access.
                  </Text>
                </BlockStack>
                <PermissionEditor selected={selected} onChange={setSelected} />
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>

        <Layout.Section variant="oneThird">
          <BlockStack gap="400">
            <Card padding="0">
              <BlockStack gap="0">
                <Card>
                  <BlockStack gap="100">
                    <Text as="h2" variant="headingMd">
                      Users
                    </Text>
                    <Text as="p" variant="bodySm" tone="subdued">
                      {users.length === 0
                        ? "No users are assigned this role."
                        : `${users.length} user${users.length === 1 ? "" : "s"} assigned.`}
                    </Text>
                  </BlockStack>
                </Card>
                {users.length > 0 ? (
                  <IndexTable
                    resourceName={{ singular: "user", plural: "users" }}
                    itemCount={users.length}
                    selectable={false}
                    headings={[
                      { title: "Name" },
                      { title: "Status" },
                    ]}
                  >
                    {users.map((person, index) => (
                      <IndexTable.Row id={person.id} key={person.id} position={index}>
                        <IndexTable.Cell>
                          <PolarisLink url={`/control/staff/${person.id}`}>
                            {person.name}
                          </PolarisLink>
                          <Text as="p" variant="bodySm" tone="subdued">
                            {person.email}
                          </Text>
                        </IndexTable.Cell>
                        <IndexTable.Cell>
                          <Badge
                            tone={person.active ? "success" : undefined}
                            progress={person.active ? "complete" : "incomplete"}
                          >
                            {person.active ? "Active" : "Deactivated"}
                          </Badge>
                        </IndexTable.Cell>
                      </IndexTable.Row>
                    ))}
                  </IndexTable>
                ) : null}
              </BlockStack>
            </Card>

            {canDelete ? (
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingMd">
                    Delete role
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    This role has no users, so it can be removed.
                  </Text>
                  <ConfirmAction
                    intent="delete_role"
                    label="Delete role"
                    title={`Delete ${role.name}?`}
                    description="This role will be removed. You can create it again later."
                    extra={{ id: role.id }}
                    destructive
                  />
                </BlockStack>
              </Card>
            ) : null}
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
