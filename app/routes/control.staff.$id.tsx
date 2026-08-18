import { useEffect, useMemo, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import {
  Badge,
  BlockStack,
  Button,
  Card,
  ContextualSaveBar,
  DescriptionList,
  Layout,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { parseCapabilities } from "../control/capabilities";
import {
  ALL_PERMISSION_GROUPS,
  roleCategory,
} from "../control/staff-permissions";
import {
  ConfirmAction,
  useFormatStamp,
  useActionToast,
} from "../control/polaris";
import { staffRouteAction } from "../control/staff-actions.server";
import { ControlRouteError } from "../control/polaris/RouteError";

export const action = staffRouteAction;

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const actor = await requireStaff(request, "can_manage_staff");
  const person = await prisma.staffUser.findUnique({
    where: { id: params.id ?? "" },
    select: {
      id: true,
      name: true,
      email: true,
      active: true,
      createdAt: true,
      roleId: true,
      role: { select: { id: true, name: true, capabilitiesJson: true } },
    },
  });
  if (!person) throw new Response("User not found", { status: 404 });
  const roles = await prisma.role.findMany({
    select: { id: true, name: true, capabilitiesJson: true },
    orderBy: { name: "asc" },
  });
  return { person, roles, currentStaffId: actor.id };
};

export default function UserDetailPage() {
  const formatStamp = useFormatStamp();
  const { person, roles, currentStaffId } = useLoaderData<typeof loader>();
  const actionData = useActionData<{ ok: boolean; message: string }>();
  const navigation = useNavigation();
  const submit = useSubmit();
  useActionToast(actionData);

  const [name, setName] = useState(person.name);
  const [roleId, setRoleId] = useState(person.roleId);
  useEffect(() => {
    setName(person.name);
    setRoleId(person.roleId);
  }, [person.name, person.roleId]);
  const saving =
    navigation.state === "submitting" ||
    (navigation.state === "loading" &&
      navigation.formMethod != null &&
      navigation.formMethod.toUpperCase() !== "GET");
  const dirty = name.trim() !== person.name || roleId !== person.roleId;
  const isSelf = person.id === currentStaffId;
  const selectedRole = roles.find((role) => role.id === roleId) ?? person.role;
  const granted = parseCapabilities(selectedRole.capabilitiesJson);
  const category = roleCategory(granted);

  const permissionSummary = useMemo(
    () =>
      ALL_PERMISSION_GROUPS.map((group) => {
        const count = group.capabilities.filter((capability) =>
          granted.includes(capability),
        ).length;
        return {
          term: group.title,
          description: `${count} of ${group.capabilities.length}`,
        };
      }),
    [granted],
  );

  const save = () => {
    const data = new FormData();
    data.set("intent", "update_staff");
    data.set("id", person.id);
    data.set("name", name.trim());
    data.set("roleId", roleId);
    submit(data, { method: "post" });
  };

  const discard = () => {
    setName(person.name);
    setRoleId(person.roleId);
  };

  return (
    <Page fullWidth
      backAction={{ content: "Users", url: "/control/staff" }}
      title={person.name}
      subtitle={person.email}
      titleMetadata={
        <Badge
          tone={person.active ? "success" : undefined}
          progress={person.active ? "complete" : "incomplete"}
        >
          {person.active ? "Active" : "Deactivated"}
        </Badge>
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
        <Layout.AnnotatedSection
          title="Profile"
          description="Name shown in the console. Email is the sign-in identity and cannot be changed."
        >
          <Card>
            <BlockStack gap="400">
              <TextField
                label="Name"
                name="name"
                value={name}
                onChange={setName}
                autoComplete="name"
                requiredIndicator
              />
              <TextField
                label="Email"
                value={person.email}
                autoComplete="email"
                disabled
              />
              <Text as="p" variant="bodySm" tone="subdued">
                Added {formatStamp(person.createdAt)}
              </Text>
            </BlockStack>
          </Card>
        </Layout.AnnotatedSection>

        <Layout.AnnotatedSection
          title="Role"
          description="Permissions come from the assigned role. Nothing is granted per person."
        >
          <Card>
            <BlockStack gap="400">
              <Select
                label="Assigned role"
                options={roles.map((role) => ({
                  label: role.name,
                  value: role.id,
                }))}
                value={roleId}
                onChange={setRoleId}
              />
              <Text as="p" variant="bodySm" tone="subdued">
                {selectedRole?.name ?? person.role.name} · {category.label}
                {category.label === "Custom"
                  ? ` · ${category.groups.join(", ")}`
                  : ""}
              </Text>
            </BlockStack>
          </Card>
        </Layout.AnnotatedSection>

        <Layout.AnnotatedSection
          title="Permissions"
          description={`From the ${selectedRole.name} role. Edit the role to change what this user can do.`}
        >
          <Card>
            <BlockStack gap="300">
              <DescriptionList items={permissionSummary} />
              <Button url={`/control/staff/roles/${roleId}`}>View role</Button>
            </BlockStack>
          </Card>
        </Layout.AnnotatedSection>

        <Layout.AnnotatedSection
          title="Access"
          description={
            isSelf
              ? "This is your account. Ask another user with users-and-roles permission to change your access."
              : "Deactivating signs this person out immediately. Audit history is kept."
          }
        >
          <Card>
            {isSelf ? (
              <Text as="p" variant="bodySm" tone="subdued">
                You can’t deactivate your own account.
              </Text>
            ) : person.active ? (
              <ConfirmAction
                intent="toggle_staff"
                label="Deactivate user"
                title={`Deactivate ${person.name}?`}
                description={`${person.name} will lose access to the console immediately. Audit history is kept.`}
                extra={{ id: person.id }}
                destructive
              />
            ) : (
              <Form method="post">
                <input type="hidden" name="intent" value="toggle_staff" />
                <input type="hidden" name="id" value={person.id} />
                <Button submit>Reactivate user</Button>
              </Form>
            )}
          </Card>
        </Layout.AnnotatedSection>
      </Layout>
    </Page>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
