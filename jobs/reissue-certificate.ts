import { AbortTaskRunError, logger, task } from "@trigger.dev/sdk/v3";

import { HipHopDrivingCertificationValues } from "~/components/pre-certificate-forms/hiphopdriving";
import { SERVER_CONFIG } from "~/config.server";
import CertificateReadyEmail from "~/emails/certificate-ready";
import { Bucket } from "~/integrations/bucket.server";
import { EmailService } from "~/integrations/email.server";
import { Sentry } from "~/integrations/sentry";
import { CertificateService } from "~/services/certificate.server";
import { UserService } from "~/services/user.server";

import { alertIfAllocationsLow } from "./allocations-low-alert";
import { ASSET_BASE_URL, buildCertificateKey, certificateMap, formatCertificateDate } from "./certificate-generation";

type JobPayload = {
  certificateId: number;
  courseName: string;
  formData: HipHopDrivingCertificationValues;
  voidReasonCode: string;
  voidReasonDescription?: string;
  sendEmail: boolean;
};

/**
 * Voids a certificate by issuing a replacement under a new number. The voided certificate keeps its
 * record and its file. The replacement is recorded last, so a failure leaves the original current.
 */
export const reissueCertificateJob = task({
  id: "reissue-certificate",
  run: async (payload: JobPayload) => {
    const original = await CertificateService.getForRendering(payload.certificateId);
    if (!original) {
      throw new Error("Certificate not found");
    }
    if (original.replacedBy) {
      throw new AbortTaskRunError("Certificate has already been replaced");
    }

    const { userCourse } = original;
    const courseConfig = certificateMap.find((c) => c.courseIds.includes(userCourse.courseId));
    if (!courseConfig) {
      throw new Error("No certificate generation function found for course");
    }

    const allocation = await CertificateService.getNextAllocationForCourse(userCourse.courseId);
    if (!allocation) {
      Sentry.captureMessage("No certificate allocations available", { extra: { courseId: userCourse.courseId } });
      throw new Error("No certificate allocations available");
    }

    const issuedAt = new Date();
    const key = buildCertificateKey(payload.courseName, userCourse.userId);

    try {
      const canvas = await courseConfig.canvasFunction({
        userCourseId: userCourse.id,
        certificateNumber: allocation.number,
        completionDate: formatCertificateDate(userCourse.completedAt ?? original.issuedAt),
        issuedDate: formatCertificateDate(issuedAt),
        formData: payload.formData,
        replaces: { number: original.number, formData: original.formData },
      });
      if (!canvas) {
        throw new Error("Certificate generation failed");
      }
      await Bucket.uploadFile({ key, file: canvas.toBuffer("image/png") });
    } catch (error) {
      Sentry.captureException(error, { extra: { certificateId: original.id, allocationId: allocation.id } });
      await CertificateService.releaseAllocation(allocation.id);
      throw error;
    }

    try {
      await CertificateService.createReplacement({
        replacesId: original.id,
        userCourseId: userCourse.id,
        number: allocation.number,
        s3Key: key,
        issuedAt,
        formData: payload.formData,
        voidReasonCode: payload.voidReasonCode,
        voidReasonDescription: payload.voidReasonDescription,
      });
    } catch (error) {
      Sentry.captureException(error, { extra: { certificateId: original.id, allocationId: allocation.id } });
      // The insert can commit even though its response was lost. Releasing the number then would
      // issue it twice, so if this lookup throws too, the number stays used.
      const latest = await CertificateService.getForRendering(original.id);
      if (latest?.replacedBy?.number !== allocation.number) {
        await CertificateService.releaseAllocation(allocation.id);
        throw error;
      }
    }

    logger.info(`Certificate ${original.number} voided and replaced by ${allocation.number}`, {
      userCourseId: userCourse.id,
    });

    // The replacement is already recorded, so nothing below may fail the run.
    try {
      await alertIfAllocationsLow({ courseId: userCourse.courseId, courseName: payload.courseName });
    } catch (error) {
      Sentry.captureException(error);
    }

    if (!payload.sendEmail) {
      return { emailed: false };
    }

    try {
      const user = await UserService.getById(userCourse.userId);
      if (!user?.email) {
        throw new Error("Reissued certificate could not be emailed: user has no email");
      }
      await EmailService.send({
        from: `${payload.courseName} <no-reply@${SERVER_CONFIG.emailFromDomain}>`,
        to: user.email,
        subject: "Your replacement certificate is ready!",
        react: CertificateReadyEmail({
          firstName: user.firstName,
          courseName: payload.courseName,
          downloadUrl: `${ASSET_BASE_URL}/${key}`,
        }),
      });
      return { emailed: true };
    } catch (error) {
      Sentry.captureException(error, { extra: { userCourseId: userCourse.id } });
      logger.error("Failed to email reissued certificate", { error, userCourseId: userCourse.id });
      return { emailed: false };
    }
  },
});
