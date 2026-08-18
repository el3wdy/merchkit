-- CreateTable
CREATE TABLE IF NOT EXISTS "Session" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "isOnline" BOOLEAN NOT NULL DEFAULT false,
    "scope" TEXT,
    "expires" DATETIME,
    "accessToken" TEXT NOT NULL,
    "userId" BIGINT,
    "firstName" TEXT,
    "lastName" TEXT,
    "email" TEXT,
    "accountOwner" BOOLEAN NOT NULL DEFAULT false,
    "locale" TEXT,
    "collaborator" BOOLEAN DEFAULT false,
    "emailVerified" BOOLEAN DEFAULT false,
    "refreshToken" TEXT,
    "refreshTokenExpires" DATETIME
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShopSetting" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "data" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "JobRun" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "featureId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "message" TEXT,
    "cursor" INTEGER NOT NULL DEFAULT 0,
    "cursorGid" TEXT,
    "cancelRequested" BOOLEAN NOT NULL DEFAULT false,
    "log" TEXT NOT NULL DEFAULT '',
    "startedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" DATETIME
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProductRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "gid" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL,
    "published" BOOLEAN NOT NULL DEFAULT true,
    "vendor" TEXT NOT NULL DEFAULT '',
    "productType" TEXT NOT NULL DEFAULT '',
    "snapshot" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "shopifyUpdatedAt" DATETIME,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "CollectionRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "gid" TEXT NOT NULL,
    "handle" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "productGids" TEXT NOT NULL,
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "shopifyUpdatedAt" DATETIME,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProductProfile" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "productGid" TEXT NOT NULL,
    "profileJson" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ProductAttribute" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "productGid" TEXT NOT NULL,
    "attribute" TEXT NOT NULL,
    "normalizedValue" TEXT NOT NULL,
    "originalValue" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "confidence" REAL NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Relationship" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "sourceGid" TEXT NOT NULL,
    "targetGid" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "relevance" REAL NOT NULL DEFAULT 0,
    "compatibility" REAL NOT NULL DEFAULT 0,
    "relationshipScore" REAL NOT NULL DEFAULT 0,
    "confidence" REAL NOT NULL DEFAULT 0,
    "evidenceJson" TEXT NOT NULL DEFAULT '[]',
    "conflictsJson" TEXT NOT NULL DEFAULT '[]',
    "locked" BOOLEAN NOT NULL DEFAULT false,
    "origin" TEXT NOT NULL DEFAULT 'auto',
    "position" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "MerchantSignal" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "sourceGid" TEXT NOT NULL,
    "targetGid" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ManagedMetafield" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "namespace" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "ownerType" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "WebhookEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "webhookId" TEXT NOT NULL,
    "resourceGid" TEXT,
    "payload" TEXT NOT NULL,
    "shopifyUpdatedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" DATETIME,
    "error" TEXT,
    "retryCount" INTEGER NOT NULL DEFAULT 0,
    "changedFields" TEXT
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShopSyncState" (
    "shop" TEXT NOT NULL PRIMARY KEY,
    "initialSyncStatus" TEXT NOT NULL DEFAULT 'pending',
    "lastWebhookAt" DATETIME,
    "lastReconcileAt" DATETIME,
    "webhookHealth" TEXT NOT NULL DEFAULT 'unknown',
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Plan" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "handle" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "monthlyPriceCents" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "trialDays" INTEGER NOT NULL DEFAULT 14,
    "limitsJson" TEXT NOT NULL DEFAULT '{}',
    "featuresJson" TEXT NOT NULL DEFAULT '{}',
    "active" BOOLEAN NOT NULL DEFAULT true
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ShopAccount" (
    "id" TEXT,
    "shop" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL DEFAULT '',
    "email" TEXT,
    "ownerName" TEXT,
    "country" TEXT,
    "currency" TEXT,
    "shopifyStoreGid" TEXT,
    "planId" TEXT,
    "subscriptionStatus" TEXT NOT NULL DEFAULT 'trial',
    "serviceStatus" TEXT NOT NULL DEFAULT 'active',
    "publishEnabled" BOOLEAN NOT NULL DEFAULT true,
    "webhookProcessingEnabled" BOOLEAN NOT NULL DEFAULT true,
    "trialEndsAt" DATETIME,
    "cancelledAt" DATETIME,
    "pausedAt" DATETIME,
    "customLimitsJson" TEXT,
    "customPriceCents" INTEGER,
    "isInternal" BOOLEAN NOT NULL DEFAULT false,
    "isTest" BOOLEAN NOT NULL DEFAULT false,
    "installedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uninstalledAt" DATETIME,
    "lastActivityAt" DATETIME,
    "assignedStaffId" TEXT,
    "priority" TEXT,
    "tags" TEXT NOT NULL DEFAULT '',
    "followUpAt" DATETIME,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "FeatureOverride" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "featureKey" TEXT NOT NULL,
    "mode" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Role" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "capabilitiesJson" TEXT NOT NULL DEFAULT '[]'
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "StaffUser" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffUser_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "AuditLog" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "actorId" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "shop" TEXT,
    "oldValue" TEXT,
    "newValue" TEXT,
    "reason" TEXT,
    "ip" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "ActivityEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "payload" TEXT NOT NULL DEFAULT '{}',
    "actor" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "InternalNote" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "staffName" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Alert" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT,
    "type" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'open',
    "message" TEXT NOT NULL,
    "acknowledgedAt" DATETIME,
    "acknowledgedBy" TEXT,
    "resolvedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "UsageCounter" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "costCents" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "PlatformConfig" (
    "key" TEXT NOT NULL PRIMARY KEY,
    "valueJson" TEXT NOT NULL,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobRun_shop_featureId_startedAt_idx" ON "JobRun"("shop", "featureId", "startedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "JobRun_status_idx" ON "JobRun"("status");

-- CreateIndex
-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductRecord_shop_status_idx" ON "ProductRecord"("shop", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductRecord_shop_archived_idx" ON "ProductRecord"("shop", "archived");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductRecord_shop_contentHash_idx" ON "ProductRecord"("shop", "contentHash");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ProductRecord_shop_gid_key" ON "ProductRecord"("shop", "gid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CollectionRecord_shop_handle_idx" ON "CollectionRecord"("shop", "handle");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CollectionRecord_shop_gid_key" ON "CollectionRecord"("shop", "gid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ProductProfile_shop_productGid_key" ON "ProductProfile"("shop", "productGid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductAttribute_shop_attribute_normalizedValue_idx" ON "ProductAttribute"("shop", "attribute", "normalizedValue");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ProductAttribute_shop_productGid_idx" ON "ProductAttribute"("shop", "productGid");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Relationship_shop_sourceGid_status_idx" ON "Relationship"("shop", "sourceGid", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Relationship_shop_targetGid_idx" ON "Relationship"("shop", "targetGid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Relationship_shop_sourceGid_targetGid_type_key" ON "Relationship"("shop", "sourceGid", "targetGid", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "MerchantSignal_shop_sourceGid_idx" ON "MerchantSignal"("shop", "sourceGid");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ManagedMetafield_shop_namespace_key_ownerType_key" ON "ManagedMetafield"("shop", "namespace", "key", "ownerType");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WebhookEvent_shop_status_receivedAt_idx" ON "WebhookEvent"("shop", "status", "receivedAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "WebhookEvent_shop_resourceGid_idx" ON "WebhookEvent"("shop", "resourceGid");

-- CreateIndex
-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "WebhookEvent_shop_webhookId_key" ON "WebhookEvent"("shop", "webhookId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Plan_handle_key" ON "Plan"("handle");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "ShopAccount_id_key" ON "ShopAccount"("id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShopAccount_subscriptionStatus_idx" ON "ShopAccount"("subscriptionStatus");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShopAccount_serviceStatus_idx" ON "ShopAccount"("serviceStatus");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShopAccount_planId_idx" ON "ShopAccount"("planId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ShopAccount_uninstalledAt_idx" ON "ShopAccount"("uninstalledAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "FeatureOverride_shop_idx" ON "FeatureOverride"("shop");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "FeatureOverride_shop_featureKey_key" ON "FeatureOverride"("shop", "featureKey");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Role_name_key" ON "Role"("name");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "StaffUser_email_key" ON "StaffUser"("email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_shop_createdAt_idx" ON "AuditLog"("shop", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ActivityEvent_shop_createdAt_idx" ON "ActivityEvent"("shop", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "ActivityEvent_type_idx" ON "ActivityEvent"("type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "InternalNote_shop_createdAt_idx" ON "InternalNote"("shop", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Alert_status_createdAt_idx" ON "Alert"("status", "createdAt");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Alert_shop_type_idx" ON "Alert"("shop", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "UsageCounter_shop_period_idx" ON "UsageCounter"("shop", "period");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "UsageCounter_shop_period_key_key" ON "UsageCounter"("shop", "period", "key");
