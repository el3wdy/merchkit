import { Outlet } from "react-router";
import { ControlRouteError } from "../control/polaris";

/**
 * Flat routes nest `control.jobs.$id` under this file, so `/control/jobs` needs a
 * pass-through layout and the index UI lives in `control.jobs._index.tsx` — the
 * same shape as `control.stores.tsx`. Keeping this file free of a loader means
 * the index query does not run when a job detail page is opened.
 */
export default function JobsLayout() {
  return <Outlet />;
}

export function ErrorBoundary() {
  return <ControlRouteError />;
}
