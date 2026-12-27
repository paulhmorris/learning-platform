import { beforeEach, describe, expect, it, vi } from "vitest";

const { trigger } = vi.hoisted(() => ({ trigger: vi.fn() }));

vi.mock("@trigger.dev/sdk/v3", () => ({ tasks: { trigger } }));
vi.mock("~/integrations/cms.server", () => ({
  cms: { findOne: vi.fn(() => Promise.resolve({ data: { attributes: { title: "Hip Hop Driving" } } })) },
}));
vi.mock("~/integrations/logger.server", () => ({
  createLogger: () => ({ info: vi.fn(), error: vi.fn(), debug: vi.fn(), warn: vi.fn() }),
}));
vi.mock("~/integrations/sentry", () => ({ Sentry: { captureException: vi.fn() } }));
vi.mock("~/lib/toast.server", () => ({
  Toasts: { dataWithError: vi.fn((data: object, toast: object) => ({ ...data, toast })) },
}));
vi.mock("~/services/course.server", () => ({ CourseService: { getById: vi.fn(() => ({ strapiId: 1 })) } }));
vi.mock("~/services/session.server", () => ({ SessionService: { requireAdmin: vi.fn(() => ({ id: "admin_1" })) } }));
vi.mock("~/services/certificate.server", () => ({
  CertificateService: { getCurrentByUserAndCourse: vi.fn(), amendFormData: vi.fn() },
}));

import { action } from "~/routes/admin.users.$id.certificate.$courseId";
import { CertificateService } from "~/services/certificate.server";

const mockCertificateService = vi.mocked(CertificateService);

const answers = {
  firstName: "Jane",
  lastName: "Doe",
  street: "123 Main St",
  city: "Lubbock",
  state: "TX",
  zipCode: "79401",
  driversLicenseNumber: "1234567890",
  driversLicenseState: "TX",
  dateOfBirth: "01/01/2000",
  phoneNumber: "555-123-4567",
  gender: "F",
  reasonCode: "T",
  courtName: "Travis County",
};

function setCurrent(overrides: object = {}) {
  mockCertificateService.getCurrentByUserAndCourse.mockResolvedValue({
    id: 42,
    certificate: {
      id: 7,
      number: "100",
      s3Key: "a.png",
      issuedAt: new Date(),
      isExported: null,
      formData: answers,
      ...overrides,
    },
  });
}

function submit(fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return action({
    params: { id: "user_1", courseId: "course_1" },
    request: { formData: () => Promise.resolve(body) },
  } as never);
}

describe("admin certificate action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    trigger.mockResolvedValue({ id: "run_1", publicAccessToken: "token" });
  });

  it.each(["amend", "regenerate", "reissue"])("rejects %s from a page showing an older certificate", async (intent) => {
    setCurrent({ id: 8, number: "101" });

    const result = await submit({ ...answers, intent, certificateId: "7", voidReasonCode: "01" });

    expect(result).toMatchObject({ ok: false });
    expect(trigger).not.toHaveBeenCalled();
    expect(mockCertificateService.amendFormData).not.toHaveBeenCalled();
  });

  it("reissues the certificate the page was showing", async () => {
    setCurrent({ isExported: new Date() });

    await submit({ ...answers, intent: "reissue", certificateId: "7", voidReasonCode: "01" });

    expect(trigger).toHaveBeenCalledWith(
      "reissue-certificate",
      expect.objectContaining({ certificateId: 7, voidReasonCode: "01", formData: answers }),
    );
  });

  it("does not reissue an unexported certificate whose answers are invalid", async () => {
    setCurrent({ formData: null });

    const result = await submit({ ...answers, intent: "reissue", certificateId: "7", voidReasonCode: "01" });

    expect(result).toMatchObject({ ok: false });
    expect(trigger).not.toHaveBeenCalled();
  });

  it("does not change the answers of an exported certificate", async () => {
    setCurrent({ isExported: new Date() });

    const result = await submit({ ...answers, intent: "amend", certificateId: "7" });

    expect(result).toMatchObject({ ok: false });
    expect(mockCertificateService.amendFormData).not.toHaveBeenCalled();
    expect(trigger).not.toHaveBeenCalled();
  });

  it("regenerates an exported certificate's file from its stored answers", async () => {
    setCurrent({ isExported: new Date() });

    await submit({ intent: "regenerate", certificateId: "7" });

    expect(mockCertificateService.amendFormData).not.toHaveBeenCalled();
    expect(trigger).toHaveBeenCalledWith("regenerate-certificate", expect.objectContaining({ certificateId: 7 }));
  });
});
