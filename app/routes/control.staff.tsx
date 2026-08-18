import { Outlet } from "react-router";
import { staffRouteAction } from "../control/staff-actions.server";
import { ControlRouteError } from "../control/polaris/RouteError";

export const action = staffRouteAction;

export default function StaffLayout() {
  return <Outlet />;
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
