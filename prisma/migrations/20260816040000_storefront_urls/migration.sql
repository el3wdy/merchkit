-- Shopify primary-domain URL used for safe links from operational records to
-- the public storefront. Existing rows remain valid and are populated on the
-- next authenticated install or reinstall.
ALTER TABLE "ShopAccount" ADD COLUMN "storeUrl" TEXT;
