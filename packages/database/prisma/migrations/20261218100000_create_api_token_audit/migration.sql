-- Append-only audit of API tokens (shared platform auth code). No foreign keys, so history
-- outlives a token and a Project; no column holds a token value, its hash or a prefix of it.
-- Rows older than 90 days are deleted by a daily job. Additive.
-- Rollback: DROP TABLE "api_token_audit".

-- CreateTable
CREATE TABLE "api_token_audit" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "occurred_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "actor" VARCHAR(32) NOT NULL,
    "token_id" UUID,
    "action" VARCHAR(64) NOT NULL,
    "project_id" UUID,
    "result" VARCHAR(8) NOT NULL,
    "reason" VARCHAR(64),
    "ip" VARCHAR(64) NOT NULL,
    "correlation_id" VARCHAR(64) NOT NULL,
    "route" VARCHAR(200) NOT NULL,

    CONSTRAINT "api_token_audit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "api_token_audit_token_id_occurred_at_idx" ON "api_token_audit"("token_id", "occurred_at" DESC);

-- CreateIndex
CREATE INDEX "api_token_audit_occurred_at_idx" ON "api_token_audit"("occurred_at");

-- Prisma cannot express CHECK constraints: added by hand.
ALTER TABLE "api_token_audit" ADD CONSTRAINT "api_token_audit_result_check" CHECK ("result" IN ('ok', 'denied'));
