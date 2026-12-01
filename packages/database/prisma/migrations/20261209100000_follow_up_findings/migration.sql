-- A Follow-up to a Run whose review did not pass may carry the open findings of that review to
-- the work Phase. The Follow-up message keeps what it carried, taken when it was requested, so a
-- later change cannot alter what was handed over. Additive: nothing is dropped, so it can be
-- rolled back by dropping the constraint and the column.

-- AlterTable
ALTER TABLE "run_messages" ADD COLUMN     "handed_findings" JSONB;

-- Prisma cannot express CHECK constraints: added by hand. Only a Follow-up carries findings, and
-- what it carries is an object.
ALTER TABLE "run_messages" ADD CONSTRAINT "run_messages_handed_findings_check" CHECK (
    "handed_findings" IS NULL
    OR ("kind" = 'follow_up' AND jsonb_typeof("handed_findings") = 'object')
);
