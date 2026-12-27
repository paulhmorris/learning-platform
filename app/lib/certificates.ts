import * as z from "zod";

/** TDLR course provider license number. */
export const CP_LICENSE_NUMBER = "CP1198";

const OTHER_VOID_REASON_CODE = "12";

/**
 * TDLR's "void code reason" list. 02 (completion date correction) is left out because the
 * completion date is system-recorded and can't be changed while reissuing.
 */
export const VOID_REASONS = [
  { value: "01", label: "Court name correction" },
  { value: "03", label: "Name correction" },
  { value: "04", label: "Date of birth correction" },
  { value: "05", label: "Driver's license number correction" },
  { value: "06", label: "Address correction" },
  { value: "07", label: "Unusable, damaged in the mail" },
  { value: "08", label: "Court copy not received in envelope" },
  { value: "09", label: "Improperly printed or illegible" },
  { value: "10", label: "Lost in mail, provider error" },
  { value: "11", label: "Lost in mail, reason unknown" },
  { value: OTHER_VOID_REASON_CODE, label: "Other" },
];

export function getVoidReasonLabel(code: string | null) {
  return VOID_REASONS.find((reason) => reason.value === code)?.label;
}

export function isOtherVoidReason(code: string | null | undefined) {
  return code === OTHER_VOID_REASON_CODE;
}

export const voidReasonSchema = z
  .object({
    voidReasonCode: z
      .string()
      .refine((code) => VOID_REASONS.some((reason) => reason.value === code), "Please select a reason."),
    voidReasonDescription: z.string().max(100, "Description must be 100 characters or less.").optional(),
  })
  .refine((data) => !isOtherVoidReason(data.voidReasonCode) || Boolean(data.voidReasonDescription?.trim()), {
    message: "Please describe the reason.",
    path: ["voidReasonDescription"],
  });

export function getCurrentCertificate<T extends { replacedBy: object | null }>(certificates: Array<T>) {
  return certificates.find((certificate) => !certificate.replacedBy) ?? null;
}
