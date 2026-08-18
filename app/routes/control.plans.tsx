import { Outlet } from "react-router";
import { ControlRouteError } from "../control/polaris";

/**
 * Nested `control.plans.$id` requires a pass-through layout so the index
 * query does not run on the plan detail page.
 */
export default function PlansLayout() {
  return <Outlet />;
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
