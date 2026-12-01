-- The part of the Run (0 = the first run, then each Follow-up) and the round within it (1 = the
-- first, then one more each time a send-back runs the Phase again) a Run step was taken in, so Token usage can be added up per
-- Phase, part and round. Null for a step stored before they were recorded. Additive.

-- AlterTable
ALTER TABLE "run_steps" ADD COLUMN     "part" INTEGER,
ADD COLUMN     "round" INTEGER;

-- Prisma cannot express CHECK constraints: added by hand. Both are set, or neither.
ALTER TABLE "run_steps" ADD CONSTRAINT "run_steps_part_round_check" CHECK (
    ("part" IS NULL AND "round" IS NULL)
    OR ("part" IS NOT NULL AND "round" IS NOT NULL AND "part" >= 0 AND "round" >= 1)
);
