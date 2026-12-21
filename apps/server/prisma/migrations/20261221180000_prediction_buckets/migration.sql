-- Update PredictionOption enum to 0-5, 6-10, 11+ run buckets
CREATE TYPE "PredictionOption_new" AS ENUM ('RUNS_0_5', 'RUNS_6_10', 'RUNS_11_PLUS');

ALTER TABLE "Prediction"
  ALTER COLUMN "option" TYPE "PredictionOption_new"
  USING (
    CASE "option"::text
      WHEN 'RUNS_0_4' THEN 'RUNS_0_5'::"PredictionOption_new"
      WHEN 'RUNS_5_8' THEN 'RUNS_6_10'::"PredictionOption_new"
      WHEN 'RUNS_9_12' THEN 'RUNS_6_10'::"PredictionOption_new"
      WHEN 'RUNS_13_PLUS' THEN 'RUNS_11_PLUS'::"PredictionOption_new"
      ELSE 'RUNS_6_10'::"PredictionOption_new"
    END
  );

DROP TYPE "PredictionOption";
ALTER TYPE "PredictionOption_new" RENAME TO "PredictionOption";
