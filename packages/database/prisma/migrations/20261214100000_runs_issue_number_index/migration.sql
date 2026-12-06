-- The Runs list narrowed to the Runs of one Issue (`executions` module). Additive.
-- Rollback: DROP INDEX "runs_issue_number_created_at_id_idx";

-- CreateIndex
CREATE INDEX "runs_issue_number_created_at_id_idx" ON "runs"("issue_number", "created_at" DESC, "id" DESC);
