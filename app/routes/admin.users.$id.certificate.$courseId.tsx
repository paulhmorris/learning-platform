import { FormApi, parseFormData, ValidatedForm, validationError } from "@rvf/react-router";
import type { AnyRealtimeRun } from "@trigger.dev/sdk/v3";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ActionFunctionArgs,
  Link,
  LoaderFunctionArgs,
  useFetcher,
  useLoaderData,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router";
import { toast } from "sonner";
import * as z from "zod";

import { BackLink } from "~/components/common/back-link";
import { Callout } from "~/components/common/callout";
import { ErrorComponent } from "~/components/error-component";
import {
  emptyHipHopDrivingCertificationValues,
  HiphopDrivingPreCertificateFields,
  hipHopDrivingCertificationSchema,
  HipHopDrivingCertificationValues,
} from "~/components/pre-certificate-forms/hiphopdriving";
import { AdminButton } from "~/components/ui/admin-button";
import { Badge } from "~/components/ui/badge";
import { FormField, FormSelect, UncontrolledCheckbox } from "~/components/ui/form";
import { SubmitButton } from "~/components/ui/submit-button";
import { cms } from "~/integrations/cms.server";
import { createLogger } from "~/integrations/logger.server";
import { Sentry } from "~/integrations/sentry";
import { isOtherVoidReason, VOID_REASONS, voidReasonSchema } from "~/lib/certificates";
import { isResponseLike, Responses } from "~/lib/responses.server";
import { Toasts } from "~/lib/toast.server";
import { getAssetUrl } from "~/lib/utils";
import { CertificateService } from "~/services/certificate.server";
import { CourseService } from "~/services/course.server";
import { SessionService } from "~/services/session.server";
import { APIResponseData } from "~/types/utils";

import type { regenerateCertificateJob } from "../../jobs/regenerate-certificate";
import type { reissueCertificateJob } from "../../jobs/reissue-certificate";

const RealtimeRunWatcher = lazy(() => import("~/components/admin/realtime-run-watcher"));

const logger = createLogger("Routes.Admin.Users.Certificate");

const optionsSchema = z.object({
  sendEmail: z.stringbool().catch(false),
  intent: z.enum(["amend", "regenerate", "reissue"]),
  certificateId: z.coerce.number(),
});

const reissueFormSchema = hipHopDrivingCertificationSchema.and(voidReasonSchema);

async function loadCertificateContext(userId: string, courseId: string) {
  const dbCourse = await CourseService.getById(courseId);
  const [cmsCourse, userCourse] = await Promise.all([
    cms.findOne<APIResponseData<"api::course.course">>("courses", dbCourse.strapiId, { fields: ["title"] }),
    CertificateService.getCurrentByUserAndCourse(userId, courseId),
  ]);

  return { courseName: cmsCourse.data.attributes.title, userCourse };
}

export async function loader(args: LoaderFunctionArgs) {
  await SessionService.requireAdmin(args);
  const userId = args.params.id;
  const courseId = args.params.courseId;

  if (!userId || !courseId) {
    throw Responses.notFound();
  }

  try {
    const { courseName, userCourse } = await loadCertificateContext(userId, courseId);

    if (!userCourse?.certificate) {
      logger.warn(`No issued certificate for user ${userId} in course ${courseId}`, { userId, courseId });
      throw Responses.notFound();
    }

    // Fall back to blank fields so an admin can repair a submission that no longer parses
    // instead of being locked out of the form by it.
    const parsed = hipHopDrivingCertificationSchema.safeParse(userCourse.certificate.formData);
    if (!parsed.success) {
      logger.warn(`Certificate answers for user course ${userCourse.id} are missing or invalid`, {
        userCourseId: userCourse.id,
      });
    }

    return {
      courseName,
      certificate: userCourse.certificate,
      defaultValues: parsed.success
        ? (parsed.data as HipHopDrivingCertificationValues)
        : emptyHipHopDrivingCertificationValues({ firstName: null, lastName: null, phone: null }),
      hasValidSubmission: parsed.success,
    };
  } catch (error) {
    if (isResponseLike(error)) {
      throw error;
    }
    Sentry.captureException(error, { extra: { userId, courseId } });
    logger.error(`Failed to load certificate for user ${userId} in course ${courseId}`, { userId, courseId });
    throw Responses.serverError();
  }
}

export async function action(args: ActionFunctionArgs) {
  const admin = await SessionService.requireAdmin(args);
  const userId = args.params.id;
  const courseId = args.params.courseId;

  if (!userId || !courseId) {
    return Toasts.dataWithError({ ok: false }, { message: "Error", description: "User and course are required." });
  }

  try {
    const { courseName, userCourse } = await loadCertificateContext(userId, courseId);

    if (!userCourse?.certificate) {
      return Toasts.dataWithError(
        { ok: false },
        { message: "Error", description: "This user has no issued certificate for this course." },
      );
    }

    const formData = await args.request.formData();
    const options = await parseFormData(formData, optionsSchema);
    if (options.error) {
      return validationError(options.error);
    }

    const { sendEmail, intent, certificateId } = options.data;
    const { certificate } = userCourse;

    if (certificateId !== certificate.id) {
      return Toasts.dataWithError(
        { ok: false },
        {
          message: "Error",
          description: `Certificate ${certificate.number} is now the current certificate. Check it before trying again.`,
        },
      );
    }

    const { tasks } = await import("@trigger.dev/sdk/v3");

    if (intent === "regenerate") {
      const job = await tasks.trigger<typeof regenerateCertificateJob>("regenerate-certificate", {
        certificateId,
        courseName,
        sendEmail,
      });
      logger.info(`Admin ${admin.id} regenerated the file for certificate ${certificate.number}`, { jobId: job.id });
      return { ok: true as const, runId: job.id, publicAccessToken: job.publicAccessToken, sendEmail, intent };
    }

    const answers = await parseFormData(formData, hipHopDrivingCertificationSchema);
    if (answers.error) {
      return validationError(answers.error);
    }

    if (intent === "reissue") {
      const voidReason = await parseFormData(formData, voidReasonSchema);
      if (voidReason.error) {
        return validationError(voidReason.error);
      }

      // Its replacement is held back until the original is exported, which unusable answers prevent.
      if (!certificate.isExported && !hipHopDrivingCertificationSchema.safeParse(certificate.formData).success) {
        return Toasts.dataWithError(
          { ok: false },
          { message: "Error", description: "This certificate's answers are invalid. Edit the certificate instead." },
        );
      }

      const { voidReasonCode, voidReasonDescription } = voidReason.data;
      const job = await tasks.trigger<typeof reissueCertificateJob>("reissue-certificate", {
        certificateId: certificate.id,
        courseName,
        formData: answers.data,
        voidReasonCode,
        voidReasonDescription: isOtherVoidReason(voidReasonCode) ? voidReasonDescription : undefined,
        sendEmail,
      });

      logger.info(`Admin ${admin.id} requested reissue of certificate ${certificate.number}`, {
        adminId: admin.id,
        userId,
        courseId,
        userCourseId: userCourse.id,
        certificateNumber: certificate.number,
        voidReasonCode,
        jobId: job.id,
      });

      return { ok: true as const, runId: job.id, publicAccessToken: job.publicAccessToken, sendEmail, intent };
    }

    if (certificate.isExported) {
      return Toasts.dataWithError(
        { ok: false },
        {
          message: "Error",
          description: "This certificate has already been reported to the state. Void and reissue it instead.",
        },
      );
    }

    logger.info(`Admin ${admin.id} amended certificate ${userCourse.certificate.number}`, {
      adminId: admin.id,
      userId,
      courseId,
      userCourseId: userCourse.id,
      certificateNumber: userCourse.certificate.number,
      previousFormData: certificate.formData,
      newFormData: answers.data,
      sendEmail,
    });

    await CertificateService.amendFormData({ certificateId: certificate.id, formData: answers.data });

    const job = await tasks.trigger<typeof regenerateCertificateJob>("regenerate-certificate", {
      certificateId,
      courseName,
      sendEmail,
    });

    logger.info(`Certificate regeneration job ${job.id} initiated for user course ${userCourse.id}`);

    // The token is scoped to this run; the client subscribes to it and reports the real outcome,
    // so no toast from here.
    return { ok: true as const, runId: job.id, publicAccessToken: job.publicAccessToken, sendEmail, intent };
  } catch (error) {
    Sentry.captureException(error, { extra: { userId, courseId } });
    logger.error(`Failed to amend certificate for user ${userId} in course ${courseId}`, { userId, courseId });
    return Toasts.dataWithError(
      { ok: false },
      { message: "Error", description: "Failed to save the certificate. Please try again." },
    );
  }
}

/** Statuses a run never leaves, so the toast can settle. */
const TERMINAL_STATUSES = [
  "COMPLETED",
  "CANCELED",
  "FAILED",
  "CRASHED",
  "SYSTEM_FAILURE",
  "EXPIRED",
  "TIMED_OUT",
] as const;

// A dropped subscription would otherwise leave the toast spinning forever.
const WATCH_TIMEOUT_MS = 120_000;

type WatchedRun = { runId: string; accessToken: string };

export default function AdminUserCertificate() {
  const { courseName, certificate, defaultValues, hasValidSubmission } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const navigate = useNavigate();
  const { id: userId } = useParams();
  const [searchParams] = useSearchParams();
  const isReissue = Boolean(certificate.isExported) || searchParams.has("reissue");
  const [watchedRun, setWatchedRun] = useState<WatchedRun | null>(null);
  const startedRunRef = useRef<string | null>(null);
  const settleRef = useRef<{ resolve: (emailed: boolean) => void; reject: (error: Error) => void } | null>(null);

  // Hand the toast a promise up front and settle it from the realtime subscription below.
  useEffect(() => {
    const data = fetcher.data;
    if (!data || !("runId" in data) || startedRunRef.current === data.runId) {
      return;
    }
    startedRunRef.current = data.runId;

    const promise = new Promise<boolean>((resolve, reject) => {
      settleRef.current = { resolve, reject };
    });

    const timeout = setTimeout(() => {
      settleRef.current?.reject(new Error("This is taking longer than expected. Refresh in a moment to check on it."));
      settleRef.current = null;
      setWatchedRun(null);
    }, WATCH_TIMEOUT_MS);

    toast.promise(promise, {
      loading: data.intent === "reissue" ? "Reissuing certificate…" : "Regenerating certificate…",
      success: (emailed) => {
        void navigate(`/admin/users/${userId}/courses`);
        const result =
          data.intent === "reissue" ? "Certificate voided and replacement issued." : "Certificate file updated.";
        if (!data.sendEmail) return result;
        return emailed ? `${result} The student was emailed.` : `${result} The email to the student failed to send.`;
      },
      error: (error: Error) => error.message,
      duration: 20_000,
      finally: () => clearTimeout(timeout),
    });

    setWatchedRun({ runId: data.runId, accessToken: data.publicAccessToken });
  }, [fetcher.data, navigate, userId]);

  // Settle on the run status rather than the hook's onComplete callback, which has been reported to
  // fire on non-terminal statuses and would report success before the file is rewritten.
  const handleRunChange = useCallback(
    (run: AnyRealtimeRun | undefined, error: Error | undefined) => {
      const settle = settleRef.current;
      if (!settle) {
        return;
      }

      if (error) {
        settleRef.current = null;
        setWatchedRun(null);
        settle.reject(new Error("Lost track of the job. Refresh in a moment to check on it."));
        return;
      }

      // Ignore a lingering run from a previous submission, whose terminal status would settle this
      // promise before its own run has finished.
      if (!run || run.id !== watchedRun?.runId || !TERMINAL_STATUSES.some((s) => s === run.status)) {
        return;
      }

      settleRef.current = null;
      setWatchedRun(null);
      if (run.status === "COMPLETED") {
        settle.resolve((run.output as { emailed?: boolean } | undefined)?.emailed === true);
      } else {
        settle.reject(
          new Error(
            `Job ${run.status.toLowerCase().replace(/_/g, " ")}. Check the current certificate before trying again.`,
          ),
        );
      }
    },
    [watchedRun],
  );

  const heading = isReissue ? "Void & Reissue Certificate" : "Edit Certificate";

  return (
    <>
      <title>{`${heading} | Plumb Media & Education`}</title>
      <BackLink to="../courses">Back to courses</BackLink>
      <h1 className="text-2xl">{heading}</h1>
      <p className="mt-1 text-xs text-muted-foreground">
        {courseName} • Certificate #{certificate.number} • Issued {new Date(certificate.issuedAt).toLocaleDateString()}
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Badge variant={certificate.isExported ? "success" : "outline"}>
          {certificate.isExported
            ? `Reported to the state ${new Date(certificate.isExported).toLocaleDateString()}`
            : "Not yet reported to the state"}
        </Badge>
        {certificate.s3Key ? (
          <a
            href={getAssetUrl(certificate.s3Key)}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-medium underline decoration-2"
          >
            Download current certificate
          </a>
        ) : null}
        {certificate.isExported && hasValidSubmission ? (
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="regenerate" />
            <input type="hidden" name="certificateId" value={certificate.id} />
            <AdminButton
              type="submit"
              variant="outline"
              size="sm"
              disabled={fetcher.state !== "idle" || Boolean(watchedRun)}
              title="Recreate the file from the answers already reported to the state"
            >
              Regenerate File
            </AdminButton>
          </fetcher.Form>
        ) : null}
      </div>

      {!hasValidSubmission ? (
        <Callout variant="destructive" className="mt-4 max-w-screen-md">
          This student&apos;s pre-certification answers are missing or no longer valid, so the fields below start blank.
          Fill them in completely before regenerating.
        </Callout>
      ) : null}

      {isReissue ? (
        <>
          <Callout variant="destructive" className="mt-4 max-w-screen-md">
            This voids certificate #{certificate.number} and issues a replacement with the next available number and
            today&apos;s issue date. Both stay available to the student. The replacement is reported to the state in the
            first daily export after the original has been reported.
          </Callout>
          <ValidatedForm
            key="reissue"
            id="admin-certificate-reissue-form"
            method="post"
            fetcher={fetcher}
            schema={reissueFormSchema}
            defaultValues={{ ...defaultValues, voidReasonCode: "", voidReasonDescription: "" }}
            className="mt-6"
          >
            {(form) => (
              <>
                <input type="hidden" name="intent" value="reissue" />
                <input type="hidden" name="certificateId" value={certificate.id} />
                <div className="flex max-w-lg flex-col gap-4">
                  <FormSelect
                    scope={form.scope("voidReasonCode")}
                    label="Reason for voiding"
                    placeholder="Select a reason"
                    required
                    options={VOID_REASONS}
                  />
                  {isOtherVoidReason(form.value("voidReasonCode")) ? (
                    <FormField scope={form.scope("voidReasonDescription")} label="Describe the reason" required />
                  ) : null}
                </div>
                {/* FormApi is invariant, so a form with extra fields isn't assignable without the cast. */}
                <HiphopDrivingPreCertificateFields
                  form={form as unknown as FormApi<HipHopDrivingCertificationValues>}
                />
                <div className="mt-6 flex max-w-lg flex-col gap-4">
                  <UncontrolledCheckbox name="sendEmail" value="true" label="Email the replacement to the student" />
                  <SubmitButton
                    variant="admin"
                    isSubmitting={form.formState.isSubmitting}
                    disabled={Boolean(watchedRun)}
                    className="sm:w-auto"
                  >
                    Void and Reissue
                  </SubmitButton>
                </div>
              </>
            )}
          </ValidatedForm>
        </>
      ) : (
        <>
          <Callout className="mt-4 max-w-screen-md">
            Saving overwrites the existing certificate file, so any download link already sent to the student will
            resolve to the corrected version. The certificate number and issue date do not change. To issue a new number
            instead,{" "}
            <Link to="?reissue" className="font-medium underline decoration-2">
              void and reissue
            </Link>
            .
          </Callout>
          <ValidatedForm
            key="amend"
            id="admin-certificate-form"
            method="post"
            fetcher={fetcher}
            schema={hipHopDrivingCertificationSchema}
            defaultValues={defaultValues}
            className="mt-6"
          >
            {(form) => (
              <>
                <input type="hidden" name="intent" value="amend" />
                <input type="hidden" name="certificateId" value={certificate.id} />
                <HiphopDrivingPreCertificateFields form={form} />
                <div className="mt-6 flex max-w-lg flex-col gap-4">
                  <UncontrolledCheckbox
                    name="sendEmail"
                    value="true"
                    label="Email the updated certificate to the student"
                  />
                  <SubmitButton
                    variant="admin"
                    isSubmitting={form.formState.isSubmitting}
                    disabled={Boolean(watchedRun)}
                    className="sm:w-auto"
                  >
                    Save and Regenerate
                  </SubmitButton>
                </div>
              </>
            )}
          </ValidatedForm>
        </>
      )}

      {watchedRun ? (
        <Suspense fallback={null}>
          <RealtimeRunWatcher
            key={watchedRun.runId}
            runId={watchedRun.runId}
            accessToken={watchedRun.accessToken}
            onChange={handleRunChange}
          />
        </Suspense>
      ) : null}
    </>
  );
}

export function ErrorBoundary() {
  return <ErrorComponent />;
}
