import { spawnSync } from "node:child_process";

const legacyMigrations = [
  "20240530213853_create_session_table",
  "20260816000000_baseline_application_schema",
];

function prisma(args, capture = false) {
  const result = spawnSync("npx", ["prisma", ...args], {
    cwd: process.cwd(),
    stdio: capture ? "pipe" : "inherit",
    encoding: "utf8",
  });
  if (!capture && result.status !== 0) process.exit(result.status ?? 1);
  return result;
}

function diagnosticOf(result) {
  return `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
}

function adoptLegacyBaseline() {
  console.log(
    "Production database predates Prisma Migrate. Marking the reviewed baseline as applied.",
  );
  for (const migration of legacyMigrations) {
    prisma(["migrate", "resolve", "--applied", migration]);
  }
}

// `migrate status` lists pending files even when `_prisma_migrations` is
// missing. P3005 is thrown by `migrate deploy` on a non-empty db-push schema.
const deploy = prisma(["migrate", "deploy"], true);
const diagnostic = diagnosticOf(deploy);
process.stdout.write(deploy.stdout ?? "");
process.stderr.write(deploy.stderr ?? "");

if (deploy.status === 0) process.exit(0);

if (diagnostic.includes("P3005")) {
  adoptLegacyBaseline();
  prisma(["migrate", "deploy"]);
  process.exit(0);
}

process.exit(deploy.status ?? 1);
