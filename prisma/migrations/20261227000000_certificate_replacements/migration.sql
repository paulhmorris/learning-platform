-- DropIndex
DROP INDEX "Certificate_userCourseId_key";

-- AlterTable
ALTER TABLE "Certificate" ADD COLUMN     "formData" JSONB,
ADD COLUMN     "replacesId" INTEGER,
ADD COLUMN     "voidReasonCode" TEXT,
ADD COLUMN     "voidReasonDescription" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Certificate_replacesId_key" ON "Certificate"("replacesId");

-- AddForeignKey
ALTER TABLE "Certificate" ADD CONSTRAINT "Certificate_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "Certificate"("id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- Prisma cannot express partial indexes. Keeps concurrent claims from issuing two original certificates.
CREATE UNIQUE INDEX "Certificate_userCourseId_original_key" ON "Certificate"("userCourseId") WHERE "replacesId" IS NULL;

-- Backfill
UPDATE "Certificate" c
SET "formData" = s."formData"
FROM "PreCertificationFormSubmission" s
WHERE s."userCourseId" = c."userCourseId";
