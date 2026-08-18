import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
import prisma from "../db.server";
import { ALL_CAPABILITIES, parseCapabilities } from "./capabilities";
import { clientIp, requireStaff, type ControlStaff } from "./auth.server";
import { writeAudit } from "./audit";
import { hashPassword } from "./password";
import { MIN_PASSWORD_LENGTH } from "./staff-permissions";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isPrivilegedCapabilities(raw: string): boolean {
  const granted = parseCapabilities(raw);
  return ALL_CAPABILITIES.every((capability) => granted.includes(capability));
}

function isPrivilegedActor(actor: ControlStaff): boolean {
  return ALL_CAPABILITIES.every((capability) => actor.capabilities.includes(capability));
}

export async function handleStaffAction(
  actor: ControlStaff,
  form: FormData,
  ip: string | null,
): Promise<{ ok: true; message: string } | { ok: false; message: string }> {
  const intent = String(form.get("intent") ?? "");
  switch (intent) {
    case "create_role": {
      const name = String(form.get("name") ?? "").trim();
      if (!name) return { ok: false, message: "Enter a role name" };
      const existing = await prisma.role.findUnique({ where: { name } });
      if (existing) return { ok: false, message: "A role with that name already exists" };
      const role = await prisma.role.create({
        data: { name, capabilitiesJson: JSON.stringify([]) },
      });
      await writeAudit({
        staff: actor,
        action: "create_role",
        newValue: role.id,
        ip,
      });
      throw redirect(`/control/staff/roles/${role.id}`);
    }
    case "save_role": {
      const id = String(form.get("id") ?? "");
      const name = String(form.get("name") ?? "").trim();
      if (!name) return { ok: false, message: "Enter a role name" };
      const clash = await prisma.role.findFirst({
        where: { name, NOT: { id } },
        select: { id: true },
      });
      if (clash) return { ok: false, message: "A role with that name already exists" };
      const selected = ALL_CAPABILITIES.filter((cap) => form.get(cap) === "on");
      const current = await prisma.role.findUnique({ where: { id } });
      if (!current) return { ok: false, message: "Role not found" };
      if (
        !isPrivilegedActor(actor) &&
        (isPrivilegedCapabilities(current.capabilitiesJson) || selected.length === ALL_CAPABILITIES.length)
      ) {
        return { ok: false, message: "Only a full-access owner can manage a full-access role" };
      }
      await prisma.role.update({
        where: { id },
        data: { name, capabilitiesJson: JSON.stringify(selected) },
      });
      await writeAudit({
        staff: actor,
        action: "update_role",
        newValue: id,
        ip,
      });
      return { ok: true, message: "Role saved" };
    }
    case "delete_role": {
      const id = String(form.get("id") ?? "");
      const assigned = await prisma.staffUser.count({ where: { roleId: id } });
      if (assigned > 0) {
        return {
          ok: false,
          message: "Reassign users before deleting this role",
        };
      }
      await prisma.role.delete({ where: { id } });
      await writeAudit({
        staff: actor,
        action: "delete_role",
        oldValue: id,
        ip,
      });
      throw redirect("/control/staff/roles");
    }
    case "create_staff": {
      const email = String(form.get("email") ?? "").trim().toLowerCase();
      const name = String(form.get("name") ?? "").trim();
      const password = String(form.get("password") ?? "");
      const roleId = String(form.get("roleId") ?? "");
      if (!name) return { ok: false, message: "Enter a name" };
      if (!EMAIL_PATTERN.test(email)) {
        return { ok: false, message: "Enter a valid email address" };
      }
      if (password.length < MIN_PASSWORD_LENGTH) {
        return {
          ok: false,
          message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
        };
      }
      const role = await prisma.role.findUnique({ where: { id: roleId } });
      if (!role) return { ok: false, message: "Choose a role" };
      if (isPrivilegedCapabilities(role.capabilitiesJson) && !isPrivilegedActor(actor)) {
        return { ok: false, message: "Only a full-access owner can assign a full-access role" };
      }
      const taken = await prisma.staffUser.findUnique({ where: { email } });
      if (taken) return { ok: false, message: "That email is already in use" };
      const person = await prisma.staffUser.create({
        data: {
          email,
          name,
          passwordHash: hashPassword(password),
          roleId,
        },
      });
      await writeAudit({
        staff: actor,
        action: "create_staff",
        newValue: person.id,
        ip,
      });
      throw redirect(`/control/staff/${person.id}`);
    }
    case "update_staff": {
      const id = String(form.get("id") ?? "");
      const name = String(form.get("name") ?? "").trim();
      const roleId = String(form.get("roleId") ?? "");
      if (!name) return { ok: false, message: "Enter a name" };
      const role = await prisma.role.findUnique({ where: { id: roleId } });
      if (!role) return { ok: false, message: "Choose a role" };
      if (isPrivilegedCapabilities(role.capabilitiesJson) && !isPrivilegedActor(actor)) {
        return { ok: false, message: "Only a full-access owner can assign a full-access role" };
      }
      await prisma.staffUser.update({
        where: { id },
        data: { name, roleId },
      });
      await writeAudit({
        staff: actor,
        action: "update_staff",
        newValue: id,
        ip,
      });
      return { ok: true, message: "User saved" };
    }
    case "toggle_staff": {
      const id = String(form.get("id") ?? "");
      if (id === actor.id) {
        return { ok: false, message: "You cannot deactivate your own account" };
      }
      const staff = await prisma.staffUser.findUnique({ where: { id } });
      if (!staff) return { ok: false, message: "User not found" };
      if (staff.active) {
        const role = await prisma.role.findUnique({ where: { id: staff.roleId } });
        if (role && isPrivilegedCapabilities(role.capabilitiesJson)) {
          const activeStaff = await prisma.staffUser.findMany({
            where: { active: true },
            include: { role: true },
          });
          const activeOwners = activeStaff.filter((candidate) =>
            isPrivilegedCapabilities(candidate.role.capabilitiesJson),
          );
          if (activeOwners.length <= 1) {
            return { ok: false, message: "Keep at least one active full-access owner" };
          }
          if (!isPrivilegedActor(actor)) {
            return { ok: false, message: "Only a full-access owner can deactivate another owner" };
          }
        }
      }
      await prisma.staffUser.update({
        where: { id },
        data: { active: !staff.active },
      });
      await writeAudit({
        staff: actor,
        action: staff.active ? "deactivate_staff" : "reactivate_staff",
        newValue: id,
        ip,
      });
      return {
        ok: true,
        message: staff.active ? "User deactivated" : "User reactivated",
      };
    }
    default:
      return { ok: false, message: `Unknown action ${intent}` };
  }
}

export async function staffRouteAction({ request }: ActionFunctionArgs) {
  const actor = await requireStaff(request, "can_manage_staff");
  try {
    return await handleStaffAction(actor, await request.formData(), clientIp(request));
  } catch (error) {
    if (error instanceof Response) throw error;
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}
