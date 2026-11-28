import { parseFormData, validationError } from "@rvf/react-router";
import { ActionFunctionArgs, data, LoaderFunctionArgs, ShouldRevalidateFunctionArgs } from "react-router";
import * as z from "zod";

import { createLogger } from "~/integrations/logger.server";
import { Sentry } from "~/integrations/sentry";
import { isResponseLike } from "~/lib/responses.server";
import { Toasts } from "~/lib/toast.server";
import { number } from "~/schemas/fields";
import { LessonAccessService } from "~/services/lesson-access.server";
import { LessonService } from "~/services/lesson.server";
import { ProgressService } from "~/services/progress.server";
import { SessionService } from "~/services/session.server";

const logger = createLogger("Api.LessonProgress");

const schema = z.object({
  lessonId: number,
  intent: z.enum(["mark-complete", "increment-duration"]),
});
export const SUBMIT_INTERVAL_MS = 30_000;

export function shouldRevalidate({ formAction }: ShouldRevalidateFunctionArgs) {
  if (formAction === "/api/progress") {
    return true;
  }

  return false;
}

/**
 * Progress failures return the same shape as a success, discriminated by `ok`. An empty
 * progress list is not a neutral value in this app — it locks lessons and denies
 * certificates — so consumers must be able to tell "no progress" from "couldn't load it".
 */
const EMPTY_PROGRESS: {
  lessonProgress: Awaited<ReturnType<typeof ProgressService.getAllLesson>>;
  quizProgress: Awaited<ReturnType<typeof ProgressService.getAllQuiz>>;
} = {
  lessonProgress: [],
  quizProgress: [],
};

export async function loader(args: LoaderFunctionArgs) {
  const user = await SessionService.requireUser(args);
  try {
    // TODO: Clerk migration
    const [lessonProgress, quizProgress] = await Promise.all([
      ProgressService.getAllLesson(user.id),
      ProgressService.getAllQuiz(user.id),
    ]);
    return { ok: true as const, lessonProgress, quizProgress };
  } catch (error) {
    if (isResponseLike(error)) {
      throw error;
    }

    logger.error("Error loading lesson progress", { userId: user.id });
    Sentry.captureException(error, { extra: { userId: user.id } });
    return Toasts.dataWithError(
      { ok: false as const, ...EMPTY_PROGRESS },
      {
        message: "An error occurred trying to load your progress.",
        description: "If the problem persists, please contact support.",
      },
    );
  }
}

export async function action(args: ActionFunctionArgs) {
  // TODO: Clerk migration
  const user = await SessionService.requireUser(args);
  const result = await parseFormData(args.request, schema);
  if (result.error) {
    return validationError(result.error);
  }

  const { lessonId, intent } = result.data;

  try {
    const [duration, progress] = await Promise.all([
      LessonService.getDuration(lessonId),
      ProgressService.getByLessonId(user.id, lessonId),
    ]);

    // An existing row was access-checked when it was created.
    if (intent === "mark-complete" || !progress) {
      const { host } = new URL(args.request.url);
      const { canOpen, hasPurchased } = await LessonAccessService.getAccess({
        userId: user.id,
        host,
        lesson: { id: lessonId },
      });
      // Free preview lessons open without a purchase, but progress is only tracked for buyers.
      if (!canOpen || !hasPurchased) {
        return data(
          {
            progress: null,
            toast: {
              type: "error" as const,
              message: hasPurchased ? "This lesson is locked." : "Enroll to track your progress.",
              description: hasPurchased
                ? "Complete the previous lessons and quizzes to unlock it."
                : "Progress isn't saved while previewing a lesson.",
            },
          },
          { status: 403 },
        );
      }
    }

    // Lessons without required durations
    if (intent === "mark-complete" && !duration) {
      return data({
        progress: await ProgressService.markComplete({ userId: user.id, lessonId }),
        toast: {
          type: "success" as const,
          message: "Lesson completed!",
          description: "You may now move on to the next item.",
        },
      });
    }

    if (!duration) {
      return { progress };
    }

    // Completion flow
    if (progress && progress.durationInSeconds !== null) {
      if (progress.isCompleted) {
        return data({
          progress: null,
          toast: {
            type: "info" as const,
            message: "Lesson already completed",
            description: "You can continue to the next item.",
          },
        });
      }

      // TODO: prevent spamming the endpoint

      // Mark lesson complete if we're about to hit the required duration;
      if (progress.durationInSeconds + SUBMIT_INTERVAL_MS / 1_000 >= duration) {
        const completedProgress = await ProgressService.markComplete({
          userId: user.id,
          lessonId,
          requiredDurationInSeconds: duration,
        });
        return data({
          progress: completedProgress,
          toast: {
            type: "success" as const,
            message: "Lesson completed!",
            description: "You may now move on to the next item.",
          },
        });
      }
    }

    // Upsert progress
    const currentProgress = await ProgressService.incrementProgress(user.id, lessonId);

    return { progress: currentProgress };
  } catch (error) {
    if (isResponseLike(error)) {
      throw error;
    }

    logger.error(
      `Error processing lesson progress action for user ${user.id} on lesson ${lessonId} (intent: ${intent})`,
      { userId: user.id, lessonId, intent },
    );
    Sentry.captureException(error, { extra: { userId: user.id, lessonId, intent } });

    return data({
      progress: null,
      toast: {
        type: "error" as const,
        message: "An error occurred trying to save your progress.",
        description: "If the problem persists, please contact support.",
      },
    });
  }
}
