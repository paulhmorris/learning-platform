/* eslint-disable @typescript-eslint/no-unsafe-argument */
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as z from "zod";

// ─── Mocks ───────────────────────────────────────────────────────────────────

vi.mock("@napi-rs/canvas", () => {
  const mockCtx = {
    drawImage: vi.fn(),
    fillText: vi.fn(),
    textAlign: "",
    font: "",
    save: vi.fn(),
    strokeText: vi.fn(),
    restore: vi.fn(),
  };
  const mockCanvas = {
    getContext: vi.fn(() => mockCtx),
    toBuffer: vi.fn(() => Buffer.from("fake-png")),
  };
  return {
    createCanvas: vi.fn(() => mockCanvas),
    loadImage: vi.fn(() => Promise.resolve({ width: 1650, height: 1275 })),
    Canvas: vi.fn(),
    GlobalFonts: { has: vi.fn(() => true), register: vi.fn() },
  };
});

vi.mock("@trigger.dev/sdk/v3", () => ({
  AbortTaskRunError: class extends Error {},
  logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
  task: vi.fn((opts: { id: string; run: (...args: Array<unknown>) => unknown }) => opts),
}));

vi.mock("~/integrations/db.server", () => ({
  db: {
    preCertificationFormSubmission: { count: vi.fn() },
  },
}));

vi.mock("~/integrations/bucket.server", () => ({ Bucket: { uploadFile: vi.fn() } }));
vi.mock("~/integrations/email.server", () => ({ EmailService: { send: vi.fn() } }));
vi.mock("~/integrations/sentry", () => ({
  Sentry: { captureException: vi.fn(), captureMessage: vi.fn() },
}));

vi.mock("~/services/certificate.server", () => ({
  CertificateService: {
    getForRendering: vi.fn(),
    getNextAllocationForCourse: vi.fn(),
    getRemainingAllocationsCount: vi.fn(),
    createReplacement: vi.fn(),
    releaseAllocation: vi.fn(),
  },
}));

vi.mock("~/services/user.server", () => ({ UserService: { getById: vi.fn() } }));

vi.mock("~/config.server", () => ({ SERVER_CONFIG: { emailFromDomain: "test.com" } }));

vi.mock("~/components/pre-certificate-forms/hiphopdriving", () => ({
  hipHopDrivingCertificationSchema: z.object({
    firstName: z.string(),
    lastName: z.string(),
    street: z.string(),
    city: z.string(),
    state: z.string(),
    zipCode: z.string(),
    driversLicenseNumber: z.string(),
    dateOfBirth: z.string(),
    reasonCode: z.enum(["T", "I", "E"]),
    courtName: z.string().optional(),
  }),
}));

// ─── Imports (after mocks) ───────────────────────────────────────────────────

import { createCanvas } from "@napi-rs/canvas";

import { Bucket } from "~/integrations/bucket.server";
import { EmailService } from "~/integrations/email.server";
import { CertificateService } from "~/services/certificate.server";
import { UserService } from "~/services/user.server";

import { reissueCertificateJob } from "./reissue-certificate";

const mockCertificateService = vi.mocked(CertificateService);
const mockUserService = vi.mocked(UserService);
const mockEmailService = vi.mocked(EmailService);
const mockBucket = vi.mocked(Bucket);

const run = (reissueCertificateJob as unknown as { run: (payload: unknown) => Promise<unknown> }).run;

const formData = {
  firstName: "Jane",
  lastName: "Doe",
  street: "123 Main St",
  city: "Lubbock",
  state: "TX",
  zipCode: "79401",
  driversLicenseNumber: "1234567890",
  dateOfBirth: "01/01/2000",
  reasonCode: "T" as const,
  courtName: "Travis County",
};

const original = {
  id: 7,
  number: "100",
  s3Key: "certificates/original.png",
  issuedAt: new Date("2026-01-06T18:00:00Z"),
  formData: { ...formData, courtName: "Lubbock County" },
  replacedBy: null,
  userCourse: {
    id: 42,
    userId: "user_1",
    courseId: "cm3kbh75c0002qls5gvtkh6ev",
    completedAt: new Date("2026-01-05T18:00:00Z"),
  },
};

const payload = {
  certificateId: 7,
  courseName: "Hip Hop Driving",
  formData,
  voidReasonCode: "01",
  sendEmail: false,
};

function printedText() {
  const ctx = vi.mocked(createCanvas).mock.results[0]!.value.getContext("2d");
  return vi.mocked(ctx.fillText).mock.calls.map((call: Array<unknown>) => call[0]);
}

describe("reissueCertificateJob", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCertificateService.getForRendering.mockResolvedValue(original as never);
    mockCertificateService.getNextAllocationForCourse.mockResolvedValue({ id: 3, number: "101" } as never);
    mockCertificateService.getRemainingAllocationsCount.mockResolvedValue(100);
    mockCertificateService.createReplacement.mockResolvedValue({ id: 8 });
    mockEmailService.send.mockResolvedValue({ messageId: "msg-1" });
    mockBucket.uploadFile.mockResolvedValue({ $metadata: { httpStatusCode: 200 } } as never);
    mockUserService.getById.mockResolvedValue({ id: "user_1", email: "jane@test.com", firstName: "Jane" } as never);
  });

  it("issues a new number linked to the voided certificate, under its own file", async () => {
    await run(payload);

    const key = mockBucket.uploadFile.mock.calls[0]![0].key;
    expect(key).not.toBe(original.s3Key);
    expect(mockCertificateService.createReplacement).toHaveBeenCalledWith(
      expect.objectContaining({ replacesId: 7, userCourseId: 42, number: "101", s3Key: key, voidReasonCode: "01" }),
    );
    expect(mockEmailService.send).not.toHaveBeenCalled();
  });

  it("prints the replaced number, only the changed values, and the original completion date", async () => {
    await run(payload);

    const printed = printedText();
    expect(printed).toContain("101");
    expect(printed).toContain("Changed from: CP1198-100");
    expect(printed).toContain("1/5/2026");
    expect(printed.filter((text: unknown) => String(text).startsWith("Changed from"))).toEqual([
      "Changed from: Lubbock County",
      "Changed from: CP1198-100",
      "Changed from: CP1198-100",
    ]);
  });

  it("prints no court change for a student who has no court", async () => {
    const insurance = { ...formData, reasonCode: "I" as const, courtName: undefined };
    mockCertificateService.getForRendering.mockResolvedValue({ ...original, formData: insurance } as never);

    await run({ ...payload, formData: { ...insurance, street: "9 Oak Ave" } });

    const printed = printedText();
    expect(printed).toContain("123 Main St");
    expect(printed.filter((text: unknown) => /^Changed from: (?!CP)/.test(String(text)))).toEqual([]);
  });

  it("releases the number when the replacement was not saved", async () => {
    mockCertificateService.createReplacement.mockRejectedValue(new Error("DB down"));

    await expect(run(payload)).rejects.toThrow("DB down");
    expect(mockCertificateService.releaseAllocation).toHaveBeenCalledWith(3);
  });

  it("keeps the number when the replacement was saved but the response was lost", async () => {
    mockCertificateService.createReplacement.mockRejectedValue(new Error("Connection reset"));
    mockCertificateService.getForRendering
      .mockResolvedValueOnce(original as never)
      .mockResolvedValueOnce({ ...original, replacedBy: { number: "101" } } as never);

    await expect(run({ ...payload, sendEmail: true })).resolves.toEqual({ emailed: true });
    expect(mockCertificateService.releaseAllocation).not.toHaveBeenCalled();
  });

  it("refuses to replace a certificate twice", async () => {
    mockCertificateService.getForRendering.mockResolvedValue({ ...original, replacedBy: { number: "101" } } as never);

    await expect(run(payload)).rejects.toThrow("already been replaced");
    expect(mockCertificateService.getNextAllocationForCourse).not.toHaveBeenCalled();
  });

  it("throws when no numbers are left", async () => {
    mockCertificateService.getNextAllocationForCourse.mockResolvedValue(null);

    await expect(run(payload)).rejects.toThrow("No certificate allocations available");
    expect(mockBucket.uploadFile).not.toHaveBeenCalled();
  });

  it("releases the number and leaves the original current when the upload fails", async () => {
    mockBucket.uploadFile.mockRejectedValue(new Error("R2 down"));

    await expect(run(payload)).rejects.toThrow("R2 down");
    expect(mockCertificateService.releaseAllocation).toHaveBeenCalledWith(3);
    expect(mockCertificateService.createReplacement).not.toHaveBeenCalled();
  });

  it("does not fail the run when the email fails", async () => {
    mockEmailService.send.mockRejectedValue(new Error("SES down"));

    await expect(run({ ...payload, sendEmail: true })).resolves.toEqual({ emailed: false });
    expect(mockCertificateService.releaseAllocation).not.toHaveBeenCalled();
  });
});
