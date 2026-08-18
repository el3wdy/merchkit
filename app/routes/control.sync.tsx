import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";
import { requireStaff } from "../control/auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireStaff(request, "can_run_sync");
  throw redirect("/control/jobs?view=catalog-sync");
};
