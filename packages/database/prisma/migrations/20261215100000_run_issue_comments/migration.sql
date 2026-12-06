-- The comments of an Issue added to a Run's Task (`executions` module): how many, and by whom.
-- Additive: existing Runs get 0 and an empty list.
-- Rollback: ALTER TABLE "runs" DROP CONSTRAINT "runs_issue_comments_check";
--           ALTER TABLE "runs" DROP COLUMN "issue_comment_count", DROP COLUMN "issue_comment_authors";

-- AlterTable
ALTER TABLE "runs" ADD COLUMN     "issue_comment_authors" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "issue_comment_count" INTEGER NOT NULL DEFAULT 0;

-- Prisma cannot express CHECK constraints: added by hand. Comments are added only to a Task taken
-- from an Issue, at most a hundred, from at most twenty listed authors.
ALTER TABLE "runs" ADD CONSTRAINT "runs_issue_comments_check"
    CHECK (
      "issue_comment_count" BETWEEN 0 AND 100
      AND jsonb_typeof("issue_comment_authors") = 'array'
      AND jsonb_array_length("issue_comment_authors") <= 20
      AND ("issue_comment_count" = 0 OR "issue_number" IS NOT NULL)
    );
