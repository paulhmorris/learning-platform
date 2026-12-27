import { logger } from "@trigger.dev/sdk/v3";

import { SERVER_CONFIG } from "~/config.server";
import AllocationsLowInternalEmail from "~/emails/allocations-low-internal";
import { EmailService } from "~/integrations/email.server";
import { CertificateService } from "~/services/certificate.server";

const ALLOCATION_LOW_THRESHOLD = 10;

export async function alertIfAllocationsLow({ courseId, courseName }: { courseId: string; courseName: string }) {
  const remaining = await CertificateService.getRemainingAllocationsCount(courseId);
  if (remaining <= ALLOCATION_LOW_THRESHOLD) {
    await EmailService.send({
      to: `events@${SERVER_CONFIG.emailFromDomain}`,
      from: `Plumb Media & Education <no-reply@${SERVER_CONFIG.emailFromDomain}>`,
      subject:
        remaining === 0
          ? `🚨 Certificate allocations exhausted for ${courseName}`
          : `⚠️ Certificate allocations low for ${courseName} (${remaining} remaining)`,
      react: AllocationsLowInternalEmail({ courseName, courseId, remaining }),
    }).catch((err) => logger.warn("Failed to send allocations low email", { error: err }));
  }
}
