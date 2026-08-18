-- Managed per-store Anthropic proxy keys. The plaintext secret is never stored;
-- only a SHA-256 hash and a display prefix. Usage rows are kept after revoke.
CREATE TABLE "AnthropicStoreKey" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "keyPrefix" TEXT NOT NULL,
    "keyHash" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "monthlyLimit" INTEGER,
    "dailyLimit" INTEGER,
    "lastUsedAt" DATETIME,
    "revokedAt" DATETIME,
    "rotatedFromId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

CREATE UNIQUE INDEX "AnthropicStoreKey_keyHash_key" ON "AnthropicStoreKey"("keyHash");
CREATE INDEX "AnthropicStoreKey_shop_status_idx" ON "AnthropicStoreKey"("shop", "status");
CREATE INDEX "AnthropicStoreKey_shop_idx" ON "AnthropicStoreKey"("shop");

CREATE TABLE "AnthropicKeyUsage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "shop" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "window" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,
    "costCents" INTEGER NOT NULL DEFAULT 0
);

CREATE UNIQUE INDEX "AnthropicKeyUsage_keyId_period_window_key" ON "AnthropicKeyUsage"("keyId", "period", "window");
CREATE INDEX "AnthropicKeyUsage_shop_period_window_idx" ON "AnthropicKeyUsage"("shop", "period", "window");
CREATE INDEX "AnthropicKeyUsage_shop_keyId_idx" ON "AnthropicKeyUsage"("shop", "keyId");
