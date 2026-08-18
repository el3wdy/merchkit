import { useCallback, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { useActionData, useLoaderData, useSubmit } from "react-router";
import {
  Button,
  Card,
  IndexTable,
  Modal,
  Page,
  Text,
  TextField,
} from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { parseCapabilities } from "../control/capabilities";
import { roleCategory } from "../control/staff-permissions";
import { ResourceEmptyState, useActionToast } from "../control/polaris";
import { staffRouteAction } from "../control/staff-actions.server";
import { ControlRouteError } from "../control/polaris/RouteError";

export const action = staffRouteAction;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_manage_staff");
  const roles = await prisma.role.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { staff: true } } },
  });
  return {
    roles: roles.map((role) => {
      const granted = parseCapabilities(role.capabilitiesJson);
      const category = roleCategory(granted);
      return {
        id: role.id,
        name: role.name,
        userCount: role._count.staff,
        category: category.label,
        areas: category.groups,
        permissionCount: granted.length,
      };
    }),
  };
};

export default function RolesPage() {
  const { roles } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ ok: boolean; message: string }>();
  const [addOpen, setAddOpen] = useState(false);
  useActionToast(actionData);

  return (
    <Page
      title="Roles"
      fullWidth
      primaryAction={{ content: "Add role", onAction: () => setAddOpen(true) }}
    >
      <Card padding="0">
        {roles.length === 0 ? (
          <ResourceEmptyState
            heading="No roles yet"
            action={{ content: "Add role", onAction: () => setAddOpen(true) }}
          >
            Create a role, choose its permissions, then assign it to users.
          </ResourceEmptyState>
        ) : (
          <IndexTable
            resourceName={{ singular: "role", plural: "roles" }}
            itemCount={roles.length}
            selectable={false}
            lastColumnSticky
            headings={[
              { title: "Name" },
              { title: "Category" },
              { title: "Users", alignment: "end" },
            ]}
          >
            {roles.map((role, index) => (
              <IndexTable.Row id={role.id} key={role.id} position={index}>
                <IndexTable.Cell>
                  <Button
                    variant="plain"
                    url={`/control/staff/roles/${role.id}`}
                    dataPrimaryLink
                  >
                    {role.name}
                  </Button>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodyMd">
                    {role.category}
                  </Text>
                  {role.category === "Custom" && role.areas.length > 0 ? (
                    <Text as="p" variant="bodySm" tone="subdued">
                      {role.areas.join(", ")}
                    </Text>
                  ) : null}
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" numeric alignment="end">
                    {role.userCount}
                  </Text>
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        )}
      </Card>
      <AddRoleModal open={addOpen} onClose={() => setAddOpen(false)} />
    </Page>
  );
}

function AddRoleModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const submit = useSubmit();
  const [name, setName] = useState("");
  const valid = Boolean(name.trim());

  const close = useCallback(() => {
    setName("");
    onClose();
  }, [onClose]);

  const create = useCallback(() => {
    if (!valid) return;
    const data = new FormData();
    data.set("intent", "create_role");
    data.set("name", name.trim());
    submit(data, { method: "post" });
    close();
  }, [close, name, submit, valid]);

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add role"
      primaryAction={{
        content: "Add role",
        onAction: create,
        disabled: !valid,
      }}
      secondaryActions={[{ content: "Cancel", onAction: close }]}
    >
      <Modal.Section>
        <TextField
          label="Name"
          value={name}
          onChange={setName}
          autoComplete="off"
          requiredIndicator
          helpText="You’ll choose permissions on the next screen."
        />
      </Modal.Section>
    </Modal>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
