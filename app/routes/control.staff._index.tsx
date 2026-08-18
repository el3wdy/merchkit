import { useCallback, useEffect, useState } from "react";
import type { LoaderFunctionArgs } from "react-router";
import { Form, useActionData, useLoaderData, useSubmit } from "react-router";
import {
  Badge,
  Button,
  Card,
  FormLayout,
  IndexFilters,
  IndexFiltersMode,
  IndexTable,
  Modal,
  Page,
  Select,
  Text,
  TextField,
  useSetIndexFiltersMode,
} from "@shopify/polaris";
import type { Prisma } from "@prisma/client";
import prisma from "../db.server";
import { requireStaff } from "../control/auth.server";
import { MIN_PASSWORD_LENGTH } from "../control/staff-permissions";
import {
  ConfirmAction,
  useFormatStamp,
  NoResultsState,
  ResourceEmptyState,
  useActionToast,
  useUrlFilters,
} from "../control/polaris";
import { staffRouteAction } from "../control/staff-actions.server";
import { ControlRouteError } from "../control/polaris/RouteError";

export const action = staffRouteAction;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const VIEWS = [
  { id: "all", label: "All", status: "" },
  { id: "active", label: "Active", status: "active" },
  { id: "deactivated", label: "Deactivated", status: "deactivated" },
] as const;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const actor = await requireStaff(request, "can_manage_staff");
  const url = new URL(request.url);
  const q = url.searchParams.get("q") ?? "";
  const status = url.searchParams.get("status") ?? "";
  const where: Prisma.StaffUserWhereInput = {
    ...(q
      ? {
          OR: [{ name: { contains: q } }, { email: { contains: q } }],
        }
      : {}),
    ...(status === "active" ? { active: true } : {}),
    ...(status === "deactivated" ? { active: false } : {}),
  };
  const [roles, staff] = await Promise.all([
    prisma.role.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.staffUser.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        active: true,
        createdAt: true,
        role: { select: { id: true, name: true } },
      },
      orderBy: [{ active: "desc" }, { name: "asc" }],
    }),
  ]);
  return { roles, staff, q, status, currentStaffId: actor.id };
};

export default function UsersPage() {
  const formatStamp = useFormatStamp();
  const { roles, staff, q, status, currentStaffId } =
    useLoaderData<typeof loader>();
  const actionData = useActionData<{ ok: boolean; message: string }>();
  const [addOpen, setAddOpen] = useState(false);
  const { setFilters, clearAll, loading } = useUrlFilters();
  const { mode, setMode } = useSetIndexFiltersMode();
  const [query, setQuery] = useState(q);
  useActionToast(actionData);
  useEffect(() => setQuery(q), [q]);
  useEffect(() => {
    if (query === q) return;
    const timer = setTimeout(() => setFilters({ q: query }), 300);
    return () => clearTimeout(timer);
  }, [q, query, setFilters]);

  const selectedView = Math.max(
    0,
    VIEWS.findIndex((view) => view.status === status),
  );
  const hasFilters = Boolean(q || status);

  return (
    <Page
      title="Users"
      fullWidth
      primaryAction={
        roles.length > 0
          ? { content: "Add user", onAction: () => setAddOpen(true) }
          : undefined
      }
    >
      <Card padding="0">
        <IndexFilters
          queryValue={query}
          queryPlaceholder="Search users"
          onQueryChange={setQuery}
          onQueryClear={() => setQuery("")}
          tabs={VIEWS.map((view) => ({
            id: `users-${view.id}`,
            content: view.label,
            isLocked: true,
          }))}
          selected={selectedView}
          onSelect={(index) => setFilters({ status: VIEWS[index].status })}
          canCreateNewView={false}
          filters={[]}
          appliedFilters={[]}
          onClearAll={() => {
            setQuery("");
            clearAll();
          }}
          mode={mode}
          setMode={setMode}
          loading={loading}
          cancelAction={{
            onAction: () => {
              setQuery(q);
              setMode(IndexFiltersMode.Default);
            },
            disabled: false,
            loading: false,
          }}
        />
        {staff.length === 0 ? (
          hasFilters ? (
            <NoResultsState resource="users" />
          ) : (
            <ResourceEmptyState
              heading="No users yet"
              action={
                roles.length > 0
                  ? { content: "Add user", onAction: () => setAddOpen(true) }
                  : undefined
              }
            >
              Everyone who can sign in to the console appears here. Add the first
              user and assign them a role.
            </ResourceEmptyState>
          )
        ) : (
          <IndexTable
            resourceName={{ singular: "user", plural: "users" }}
            itemCount={staff.length}
            selectable={false}
            lastColumnSticky
            headings={[
              { title: "Name" },
              { title: "Email" },
              { title: "Role" },
              { title: "Status" },
              { title: "Added" },
              { title: "Actions", hidden: true },
            ]}
          >
            {staff.map((person, index) => (
              <IndexTable.Row id={person.id} key={person.id} position={index}>
                <IndexTable.Cell>
                  <Button
                    variant="plain"
                    url={`/control/staff/${person.id}`}
                    dataPrimaryLink
                  >
                    {person.name}
                  </Button>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodySm" tone="subdued">
                    {person.email}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Button
                    variant="plain"
                    url={`/control/staff/roles/${person.role.id}`}
                  >
                    {person.role.name}
                  </Button>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Badge
                    tone={person.active ? "success" : undefined}
                    progress={person.active ? "complete" : "incomplete"}
                  >
                    {person.active ? "Active" : "Deactivated"}
                  </Badge>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <Text as="span" variant="bodySm" tone="subdued">
                    {formatStamp(person.createdAt)}
                  </Text>
                </IndexTable.Cell>
                <IndexTable.Cell>
                  <UserRowActions
                    id={person.id}
                    name={person.name}
                    active={person.active}
                    isSelf={person.id === currentStaffId}
                  />
                </IndexTable.Cell>
              </IndexTable.Row>
            ))}
          </IndexTable>
        )}
      </Card>
      <AddUserModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        roles={roles}
      />
    </Page>
  );
}

function UserRowActions({
  id,
  name,
  active,
  isSelf,
}: {
  id: string;
  name: string;
  active: boolean;
  isSelf: boolean;
}) {
  if (isSelf) {
    return (
      <Text as="span" variant="bodySm" tone="subdued">
        You
      </Text>
    );
  }
  if (!active) {
    return (
      <Form method="post">
        <input type="hidden" name="intent" value="toggle_staff" />
        <input type="hidden" name="id" value={id} />
        <Button submit size="micro">
          Reactivate
        </Button>
      </Form>
    );
  }
  return (
    <ConfirmAction
      intent="toggle_staff"
      label="Deactivate"
      title={`Deactivate ${name}?`}
      description={`${name} will lose access to the console immediately, including any open session. Their audit history is kept and you can reactivate the account at any time.`}
      extra={{ id }}
      destructive
      size="micro"
    />
  );
}

function AddUserModal({
  open,
  onClose,
  roles,
}: {
  open: boolean;
  onClose: () => void;
  roles: Array<{ id: string; name: string }>;
}) {
  const submit = useSubmit();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState(roles[0]?.id ?? "");
  const [password, setPassword] = useState("");

  const emailValid = EMAIL_PATTERN.test(email.trim());
  const passwordValid = password.length >= MIN_PASSWORD_LENGTH;
  const valid =
    Boolean(name.trim()) && emailValid && passwordValid && Boolean(roleId);

  const reset = useCallback(() => {
    setName("");
    setEmail("");
    setPassword("");
    setRoleId(roles[0]?.id ?? "");
  }, [roles]);

  const close = useCallback(() => {
    reset();
    onClose();
  }, [onClose, reset]);

  const create = useCallback(() => {
    if (!valid) return;
    const data = new FormData();
    data.set("intent", "create_staff");
    data.set("name", name.trim());
    data.set("email", email.trim());
    data.set("roleId", roleId);
    data.set("password", password);
    submit(data, { method: "post" });
    close();
  }, [close, email, name, password, roleId, submit, valid]);

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add user"
      primaryAction={{
        content: "Add user",
        onAction: create,
        disabled: !valid,
      }}
      secondaryActions={[{ content: "Cancel", onAction: close }]}
    >
      <Modal.Section>
        <FormLayout>
          <FormLayout.Group>
            <TextField
              label="Full name"
              value={name}
              onChange={setName}
              autoComplete="name"
              requiredIndicator
            />
            <TextField
              label="Email"
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="email"
              requiredIndicator
              helpText="Used to sign in. Must be unique."
              error={
                email && !emailValid ? "Enter a valid email address" : undefined
              }
            />
          </FormLayout.Group>
          <Select
            label="Role"
            options={roles.map((role) => ({ label: role.name, value: role.id }))}
            value={roleId}
            onChange={setRoleId}
            helpText="The role decides what this person can see and do."
          />
          <TextField
            label="Temporary password"
            type="password"
            value={password}
            onChange={setPassword}
            autoComplete="new-password"
            requiredIndicator
            helpText={`At least ${MIN_PASSWORD_LENGTH} characters. Share it through a secure channel.`}
            error={
              password && !passwordValid
                ? `Use at least ${MIN_PASSWORD_LENGTH} characters`
                : undefined
            }
          />
        </FormLayout>
      </Modal.Section>
    </Modal>
  );
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
