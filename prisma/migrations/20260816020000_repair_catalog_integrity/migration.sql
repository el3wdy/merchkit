-- ProductProfile duplicated ProductAttribute and was never read. Attributes are
-- the canonical, queryable profile projection.
DROP TABLE IF EXISTS "ProductProfile";

-- Relationships are derived catalog output. Remove only rows whose endpoints
-- cannot belong to the same tenant; the next rebuild safely regenerates them.
DELETE FROM "Relationship"
WHERE NOT EXISTS (
  SELECT 1 FROM "ProductRecord" AS source
  WHERE source."shop" = "Relationship"."shop"
    AND source."gid" = "Relationship"."sourceGid"
)
OR NOT EXISTS (
  SELECT 1 FROM "ProductRecord" AS target
  WHERE target."shop" = "Relationship"."shop"
    AND target."gid" = "Relationship"."targetGid"
);
