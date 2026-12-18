-- API tokens (shared platform auth code): only the SHA-256 hash and the first 8 characters of a
-- token's value are stored. `revoked_at` and `last_used_at` stay unused until revocation and
-- last-used tracking are built. Additive.
-- Rollback: DROP TABLE "api_tokens".

-- CreateTable
CREATE TABLE "api_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(100) NOT NULL,
    "prefix" VARCHAR(8) NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "scope" VARCHAR(16) NOT NULL,
    "all_projects" BOOLEAN NOT NULL,
    "project_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "revoked_at" TIMESTAMPTZ(6),
    "last_used_at" TIMESTAMPTZ(6),

    CONSTRAINT "api_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "api_tokens_token_hash_key" ON "api_tokens"("token_hash");

-- Prisma cannot express CHECK constraints: added by hand. The only scope is read, a token reaches
-- all Projects (and lists none) or at least one listed Project, and the hash is hex.
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_scope_check" CHECK ("scope" = 'read');
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_reach_check" CHECK (
    ("all_projects" AND COALESCE(cardinality("project_ids"), 0) = 0)
    OR (NOT "all_projects" AND COALESCE(cardinality("project_ids"), 0) > 0)
);
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_name_check" CHECK (length("name") > 0);
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_token_hash_check" CHECK ("token_hash" ~ '^[0-9a-f]{64}$');
