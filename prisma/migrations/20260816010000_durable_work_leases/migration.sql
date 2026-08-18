ALTER TABLE "JobRun" ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "JobRun" ADD COLUMN "maxAttempts" INTEGER NOT NULL DEFAULT 3;
ALTER TABLE "JobRun" ADD COLUMN "leaseToken" TEXT;
ALTER TABLE "JobRun" ADD COLUMN "leaseExpiresAt" DATETIME;
CREATE INDEX "JobRun_status_leaseExpiresAt_idx" ON "JobRun"("status", "leaseExpiresAt");

ALTER TABLE "ManagedMetafield" ADD COLUMN "definitionId" TEXT;

ALTER TABLE "WebhookEvent" ADD COLUMN "claimedAt" DATETIME;
ALTER TABLE "WebhookEvent" ADD COLUMN "leaseToken" TEXT;
ALTER TABLE "WebhookEvent" ADD COLUMN "leaseExpiresAt" DATETIME;
ALTER TABLE "WebhookEvent" ADD COLUMN "nextAttemptAt" DATETIME;
CREATE INDEX "WebhookEvent_status_nextAttemptAt_leaseExpiresAt_idx" ON "WebhookEvent"("status", "nextAttemptAt", "leaseExpiresAt");
