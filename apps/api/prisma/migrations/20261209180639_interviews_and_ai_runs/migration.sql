-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('active', 'completed', 'abandoned');

-- CreateEnum
CREATE TYPE "Speaker" AS ENUM ('interviewer', 'expert');

-- CreateEnum
CREATE TYPE "AiWorkflow" AS ENUM ('interview_plan', 'next_question', 'extraction', 'doc_generation', 'embedding', 'assistant_answer');

-- CreateEnum
CREATE TYPE "AiRunStatus" AS ENUM ('succeeded', 'failed', 'validation_failed', 'refused');

-- CreateTable
CREATE TABLE "interview_sessions" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "status" "SessionStatus" NOT NULL DEFAULT 'active',
    "plan" JSONB NOT NULL,
    "coverage" JSONB NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interview_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interview_turns" (
    "id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "speaker" "Speaker" NOT NULL,
    "content" TEXT NOT NULL,
    "meta" JSONB,
    "ai_run_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "interview_turns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL,
    "workflow" "AiWorkflow" NOT NULL,
    "model" TEXT NOT NULL,
    "prompt_version" TEXT NOT NULL,
    "status" "AiRunStatus" NOT NULL,
    "effort" TEXT NOT NULL,
    "input_tokens" INTEGER NOT NULL DEFAULT 0,
    "output_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_read_tokens" INTEGER NOT NULL DEFAULT 0,
    "cache_creation_tokens" INTEGER NOT NULL DEFAULT 0,
    "cost_usd" DECIMAL(12,6),
    "llm_calls" INTEGER NOT NULL DEFAULT 1,
    "latency_ms" INTEGER NOT NULL,
    "fallback_used" BOOLEAN NOT NULL DEFAULT false,
    "error" TEXT,
    "case_id" UUID,
    "session_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "interview_sessions_case_id_idx" ON "interview_sessions"("case_id");

-- CreateIndex
CREATE UNIQUE INDEX "interview_turns_session_id_seq_key" ON "interview_turns"("session_id", "seq");

-- CreateIndex
CREATE INDEX "ai_runs_case_id_idx" ON "ai_runs"("case_id");

-- CreateIndex
CREATE INDEX "ai_runs_session_id_idx" ON "ai_runs"("session_id");

-- CreateIndex
CREATE INDEX "ai_runs_workflow_model_idx" ON "ai_runs"("workflow", "model");

-- AddForeignKey
ALTER TABLE "interview_sessions" ADD CONSTRAINT "interview_sessions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "knowledge_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_turns" ADD CONSTRAINT "interview_turns_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "interview_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interview_turns" ADD CONSTRAINT "interview_turns_ai_run_id_fkey" FOREIGN KEY ("ai_run_id") REFERENCES "ai_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "knowledge_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "interview_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Invariant: interview transcripts are append-only. Corrections are new turns, never edits.
CREATE FUNCTION interview_turns_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'interview_turns is append-only (% is not allowed)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER interview_turns_no_update_delete
  BEFORE UPDATE OR DELETE ON "interview_turns"
  FOR EACH ROW EXECUTE FUNCTION interview_turns_immutable();
