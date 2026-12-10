-- Invariant: at most one active interview session per case (also guards against double-clicks/races).
CREATE UNIQUE INDEX "interview_sessions_one_active_per_case"
  ON "interview_sessions" ("case_id") WHERE "status" = 'active';
