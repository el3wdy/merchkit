/**
 * SSR smoke test for the /control console.
 *
 * Mints a control session cookie server-side (the same way the login action
 * does, without going through a login form), then fetches every control route
 * and asserts the response renders Polaris markup rather than an error page.
 *
 * Usage:  node scripts/control-smoke.mjs [baseUrl]
 * Requires the dev server to be running. Local QA only.
 */
import { createCookieSessionStorage } from "react-router";
import { PrismaClient } from "@prisma/client";

const BASE = process.argv[2] ?? "http://localhost:3055";

const prisma = new PrismaClient();

const storage = createCookieSessionStorage({
  cookie: {
    name: "merchkit_control",
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    secure: false,
    // Mirrors secret() in app/control/auth.server.ts.
    secrets: [
      process.env.CONTROL_SESSION_SECRET || "merchkit-control-dev-secret",
    ],
  },
});

async function mintCookie() {
  const staff = await prisma.staffUser.findFirst({
    where: { active: true },
    include: { role: true },
    orderBy: { createdAt: "asc" },
  });
  if (!staff) {
    throw new Error(
      "No active staff user in the database. Load /control/login once so ensureControlSeed() runs.",
    );
  }
  const session = await storage.getSession();
  session.set("staffId", staff.id);
  const setCookie = await storage.commitSession(session, { maxAge: 3600 });
  return { cookie: setCookie.split(";")[0], staff };
}

const ROUTES = [
  ["/control", "Home"],
  ["/control/stores", "Stores index"],
  ["/control/stores?filter=Trial", "Stores — trial view"],
  ["/control/stores?q=zzz-no-match", "Stores — no results"],
  ["/control/jobs", "Jobs index"],
  ["/control/jobs?view=failed", "Jobs — failed view"],
  ["/control/webhooks", "Webhooks index"],
  ["/control/webhooks?status=failed", "Webhooks — failed view"],
  ["/control/alerts", "Alerts"],
  ["/control/plans", "Plans"],
  ["/control/plans/does-not-exist", "Plan detail — 404 state"],
  ["/control/revenue", "Revenue"],
  ["/control/usage", "Usage"],
  ["/control/staff", "Users"],
  ["/control/staff/roles", "Roles"],
  ["/control/settings", "Settings"],
  ["/control/audit", "Audit log"],
  ["/control/search", "Search — empty"],
  ["/control/search?q=test", "Search — with query"],
  ["/control/stores/does-not-exist", "Store detail — 404 state"],
  ["/control/jobs/does-not-exist", "Job detail — 404 state"],
  ["/control/webhooks/does-not-exist", "Webhook detail — 404 state"],
];

function check(html) {
  const problems = [];
  if (/Application Error/i.test(html)) problems.push("Application Error page");
  if (/Cannot read properties of null/i.test(html)) problems.push("null context crash");
  if (/Hydration failed/i.test(html)) problems.push("hydration failure");
  if (!/Polaris-/.test(html)) problems.push("no Polaris markup");
  const legacy = html.match(/_control-module__|control\.module\.css/);
  if (legacy) problems.push("legacy control.module.css markup present");
  return problems;
}

async function main() {
  const { cookie, staff } = await mintCookie();
  console.log(`Session minted for ${staff.email} (role: ${staff.role.name})`);
  console.log(`Capabilities: ${staff.role.capabilitiesJson}\n`);

  let failures = 0;
  for (const [path, label] of ROUTES) {
    let status = 0;
    let problems = [];
    try {
      const response = await fetch(`${BASE}${path}`, {
        headers: { Cookie: cookie },
        redirect: "manual",
      });
      status = response.status;
      if (status === 200) {
        problems = check(await response.text());
      } else if (status === 302) {
        problems = [`redirected to ${response.headers.get("location")}`];
      } else if (status !== 404) {
        problems = [`unexpected status ${status}`];
      } else {
        // A 404 route still renders the Polaris error boundary.
        problems = check(await response.text()).filter(
          (item) => item !== "no Polaris markup",
        );
      }
    } catch (error) {
      problems = [`request failed: ${error.message}`];
    }

    if (problems.length) {
      failures += 1;
      console.log(`FAIL  ${String(status).padEnd(3)}  ${label}  (${path})`);
      for (const problem of problems) console.log(`        → ${problem}`);
    } else {
      console.log(`ok    ${String(status).padEnd(3)}  ${label}`);
    }
  }

  console.log(
    `\n${ROUTES.length - failures}/${ROUTES.length} routes rendered cleanly.`,
  );
  await prisma.$disconnect();
  process.exit(failures ? 1 : 0);
}

main().catch(async (error) => {
  console.error(error);
  await prisma.$disconnect();
  process.exit(1);
});
