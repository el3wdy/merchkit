import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { requireStaff } from "../control/auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_manage_feature_flags");
  throw redirect("/control/settings?section=features");
};
