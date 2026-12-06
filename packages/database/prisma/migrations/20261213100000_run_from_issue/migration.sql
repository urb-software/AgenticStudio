-- Starting a Run from a GitHub Issue (`executions` module): Project lookups that read the open
-- Issues of the Project's own repository, and the Issue a Run was started from. Additive.
-- Rollback: DROP TABLE "project_lookups";
--           ALTER TABLE "runs" DROP CONSTRAINT "runs_issue_check";
--           ALTER TABLE "runs" DROP COLUMN "issue_number", DROP COLUMN "issue_title",
--             DROP COLUMN "issue_url";

-- CreateTable
CREATE TABLE "project_lookups" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "project_id" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "remote_url" VARCHAR(2048) NOT NULL,
    "search" VARCHAR(256),
    "number" INTEGER,
    "status" VARCHAR(16) NOT NULL,
    "requested_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "claimed_by" UUID,
    "claimed_at" TIMESTAMPTZ(6),
    "finished_at" TIMESTAMPTZ(6),
    "result" JSONB,
    "error" VARCHAR(500),
    "retry_at" TIMESTAMPTZ(6),

    CONSTRAINT "project_lookups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "project_lookups_status_requested_at_idx" ON "project_lookups"("status", "requested_at");

-- CreateIndex
CREATE INDEX "project_lookups_project_kind_idx" ON "project_lookups"("project_id", "kind", "requested_at" DESC);

-- AddForeignKey: the lookups are a cache of reads, removed with the Project.
ALTER TABLE "project_lookups" ADD CONSTRAINT "project_lookups_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Prisma cannot express CHECK constraints: added by hand.
ALTER TABLE "project_lookups" ADD CONSTRAINT "project_lookups_kind_check"
    CHECK ("kind" IN ('issue_list', 'issue'));

ALTER TABLE "project_lookups" ADD CONSTRAINT "project_lookups_status_check"
    CHECK ("status" IN ('requested', 'claimed', 'done', 'failed'));

-- Only an Issue lookup names a number, and only a list has search text.
ALTER TABLE "project_lookups" ADD CONSTRAINT "project_lookups_question_check"
    CHECK (
      ("kind" = 'issue' AND "number" IS NOT NULL AND "number" > 0 AND "search" IS NULL)
      OR ("kind" = 'issue_list' AND "number" IS NULL AND ("search" IS NULL OR char_length("search") BETWEEN 1 AND 256))
    );

-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "issue_number" INTEGER,
ADD COLUMN     "issue_title" VARCHAR(256),
ADD COLUMN     "issue_url" VARCHAR(2048);

-- The Issue a Run came from: all three values or none.
ALTER TABLE "runs" ADD CONSTRAINT "runs_issue_check"
    CHECK (
      ("issue_number" IS NULL AND "issue_title" IS NULL AND "issue_url" IS NULL)
      OR ("issue_number" > 0 AND "issue_title" IS NOT NULL AND "issue_url" IS NOT NULL)
    );
