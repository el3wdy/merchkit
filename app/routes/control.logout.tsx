import type { ActionFunctionArgs } from "react-router";
import { redirect } from "react-router";
import {
  clientIp,
  commitControlSession,
  destroyControlSession,
  requireStaff,
} from "../control/auth.server";
import { writeAudit } from "../control/audit";
import { recordActivity } from "../control/activity";

export const action = async ({ request }: ActionFunctionArgs) => {
  const staff = await requireStaff(request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "logout");
  if (intent === "exit_impersonation" && staff.impersonatingShop) {
    await writeAudit({
      staff,
      action: "impersonation_end",
      shop: staff.impersonatingShop,
      ip: clientIp(request),
    });
    await recordActivity({
      shop: staff.impersonatingShop,
      type: "impersonation_end",
      message: `${staff.email} stopped impersonation`,
      actor: staff.email,
    });
    const cookie = await commitControlSession(request, { staffId: staff.id });
    throw redirect("/control", { headers: { "Set-Cookie": cookie } });
  }
  const cookie = await destroyControlSession(request);
  throw redirect("/control/login", { headers: { "Set-Cookie": cookie } });
};

export const loader = async () => redirect("/control");
