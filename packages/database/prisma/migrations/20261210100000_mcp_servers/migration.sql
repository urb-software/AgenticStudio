-- The MCP servers registered in Studio (`mcp` module, Issue #396): a name, an https address and
-- the result of the last connection check. Additive.
-- Rollback: DROP TABLE "mcp_servers".

-- CreateTable
CREATE TABLE "mcp_servers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(32) NOT NULL,
    "url" VARCHAR(2048) NOT NULL,
    "last_check_at" TIMESTAMPTZ(6),
    "last_check_ok" BOOLEAN,
    "last_check_reason" VARCHAR(200),
    "last_check_tools" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "mcp_servers_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "mcp_servers_name_key" ON "mcp_servers"("name");

-- Prisma cannot express CHECK constraints: added by hand. The name's form, the address's scheme
-- and the last check's columns (all set or all null; the tools are a list) are kept by the
-- database as well as by the API.
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_name_check"
    CHECK ("name" ~ '^[a-z][a-z0-9-]{0,31}$');
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_url_check"
    CHECK ("url" LIKE 'https://%' AND "url" !~ '#');
ALTER TABLE "mcp_servers" ADD CONSTRAINT "mcp_servers_last_check_check" CHECK (
    ("last_check_at" IS NULL AND "last_check_ok" IS NULL AND "last_check_tools" IS NULL
        AND "last_check_reason" IS NULL)
    OR ("last_check_at" IS NOT NULL AND "last_check_ok" IS NOT NULL
        AND "last_check_tools" IS NOT NULL AND jsonb_typeof("last_check_tools") = 'array'
        AND ("last_check_ok" OR "last_check_reason" IS NOT NULL))
);
