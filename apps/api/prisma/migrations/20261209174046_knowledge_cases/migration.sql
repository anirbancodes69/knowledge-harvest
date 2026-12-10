-- CreateEnum
CREATE TYPE "CaseStatus" AS ENUM ('draft', 'interviewing', 'ready_for_extraction', 'extracting', 'knowledge_review', 'documenting', 'archived');

-- CreateTable
CREATE TABLE "knowledge_cases" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "context_notes" TEXT,
    "status" "CaseStatus" NOT NULL DEFAULT 'draft',
    "expert_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "knowledge_cases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "knowledge_cases_status_idx" ON "knowledge_cases"("status");

-- CreateIndex
CREATE INDEX "knowledge_cases_expert_id_idx" ON "knowledge_cases"("expert_id");

-- AddForeignKey
ALTER TABLE "knowledge_cases" ADD CONSTRAINT "knowledge_cases_expert_id_fkey" FOREIGN KEY ("expert_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "knowledge_cases" ADD CONSTRAINT "knowledge_cases_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
