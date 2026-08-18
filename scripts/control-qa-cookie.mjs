/**
 * Local QA helper: serves a one-shot page on localhost that sets a valid
 * control session cookie, so a browser can review the console without going
 * through the login form. Cookies are shared across ports on the same host,
 * so the cookie set here is sent to the dev server on its own port.
 *
 * Local development only. Never expose this or run it against a real host.
 *
 * Usage: node scripts/control-qa-cookie.mjs [port]
 */
import { createServer } from "node:http";
import { createCookieSessionStorage } from "react-router";
import { PrismaClient } from "@prisma/client";

const PORT = Number(process.argv[2] ?? 3056);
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

const staff = await prisma.staffUser.findFirst({
  where: { active: true },
  include: { role: true },
  orderBy: { createdAt: "asc" },
});
if (!staff) {
  console.error("No active staff user. Load /control/login once to seed one.");
  process.exit(1);
}

const session = await storage.getSession();
session.set("staffId", staff.id);
const setCookie = await storage.commitSession(session, { maxAge: 3600 });

createServer((req, res) => {
  res.writeHead(200, {
    "Set-Cookie": setCookie,
    "Content-Type": "text/html",
  });
  res.end(
    `<!doctype html><meta charset="utf-8"><title>Merchkit QA session</title>` +
      `<body style="font-family:system-ui;padding:2rem">` +
      `<h1>QA session set</h1>` +
      `<p>Signed in as <strong>${staff.email}</strong> (${staff.role.name}).</p>` +
      `<p><a href="http://localhost:3055/control">Open the control console →</a></p>`,
  );
}).listen(PORT, () => {
  console.log(`QA cookie server on http://localhost:${PORT} for ${staff.email}`);
});
