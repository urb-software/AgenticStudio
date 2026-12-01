-- Token usage per Run step. A Run step keeps what the CLI reported (model, four token counts) and
-- its Estimated cost, fixed when the step was stored. A Run keeps whether it records usage and how
-- many of its steps stopped before figures arrived. Additive: nothing is dropped, so it can be
-- rolled back by dropping the constraint and the columns.

-- AlterTable
ALTER TABLE "run_steps" ADD COLUMN     "usage_model" VARCHAR(128),
ADD COLUMN     "usage_input_tokens" INTEGER,
ADD COLUMN     "usage_output_tokens" INTEGER,
ADD COLUMN     "usage_cache_read_tokens" INTEGER,
ADD COLUMN     "usage_cache_write_tokens" INTEGER,
ADD COLUMN     "cost_micro_usd" BIGINT,
ADD COLUMN     "cost_source" VARCHAR(16),
ADD COLUMN     "prices_as_of" DATE;

-- AlterTable: every Run that exists now was started without recording, so it reads "not recorded";
-- the default for later Runs is to record.
ALTER TABLE "runs" ADD COLUMN     "usage_tracked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "steps_without_figures" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "runs" ALTER COLUMN "usage_tracked" SET DEFAULT true;

-- Prisma cannot express CHECK constraints: added by hand. The figures are set together or not at
-- all; the cost source says whether a cost exists and where it came from.
ALTER TABLE "run_steps" ADD CONSTRAINT "run_steps_usage_check" CHECK (
    (
        "usage_model" IS NULL
        AND "usage_input_tokens" IS NULL
        AND "usage_output_tokens" IS NULL
        AND "usage_cache_read_tokens" IS NULL
        AND "usage_cache_write_tokens" IS NULL
        AND "cost_micro_usd" IS NULL
        AND "cost_source" IS NULL
        AND "prices_as_of" IS NULL
    )
    OR (
        "usage_model" IS NOT NULL
        AND "cost_source" IS NOT NULL
        AND "usage_input_tokens" IS NOT NULL
        AND "usage_output_tokens" IS NOT NULL
        AND "usage_cache_read_tokens" IS NOT NULL
        AND "usage_cache_write_tokens" IS NOT NULL
        AND char_length("usage_model") BETWEEN 1 AND 128
        AND "usage_input_tokens" BETWEEN 0 AND 1000000000
        AND "usage_output_tokens" BETWEEN 0 AND 1000000000
        AND "usage_cache_read_tokens" BETWEEN 0 AND 1000000000
        AND "usage_cache_write_tokens" BETWEEN 0 AND 1000000000
        AND "cost_source" IN ('cli', 'price_table', 'none')
        AND ("cost_source" = 'none') = ("cost_micro_usd" IS NULL)
        AND ("cost_micro_usd" IS NULL OR "cost_micro_usd" BETWEEN 0 AND 1000000000000)
        AND ("cost_source" = 'price_table') = ("prices_as_of" IS NOT NULL)
    )
);

ALTER TABLE "runs" ADD CONSTRAINT "runs_steps_without_figures_check" CHECK (
    "steps_without_figures" >= 0
);
