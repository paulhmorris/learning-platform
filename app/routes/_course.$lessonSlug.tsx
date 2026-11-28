import { useEffect, useMemo, useRef } from "react";
import { LoaderFunctionArgs, ShouldRevalidateFunction, useLoaderData } from "react-router";
import invariant from "tiny-invariant";

import { PageTitle } from "~/components/common/page-title";
import { CoursePurchaseCTA } from "~/components/course/course-purchase-cta";
import { ErrorComponent } from "~/components/error-component";
import { LessonContentRenderer } from "~/components/lesson/lesson-content-renderer";
import { LessonProgressBar } from "~/components/lesson/lesson-progress-bar";
import { MarkCompleteButton } from "~/components/lesson/mark-complete-button";
import { useCourseData, useHasCourseAccess } from "~/hooks/useCourseData";
import { useProgress } from "~/hooks/useProgress";
import { createLogger } from "~/integrations/logger.server";
import { Analytics } from "~/integrations/mixpanel.client";
import { Sentry } from "~/integrations/sentry";
import { HttpHeaders, isResponseLike, Responses } from "~/lib/responses.server";
import { Toasts } from "~/lib/toast.server";
import { LessonAccessService } from "~/services/lesson-access.server";
import { LessonService } from "~/services/lesson.server";
import { SessionService } from "~/services/session.server";

const logger = createLogger("Routes.LessonIndex");

export const shouldRevalidate: ShouldRevalidateFunction = ({ formAction, defaultShouldRevalidate }) => {
  if (formAction?.includes("/api/progress")) {
    return false;
  }
  return defaultShouldRevalidate;
};

export function headers() {
  return {
    [HttpHeaders.CacheControl]: "private, no-store",
  };
}

export async function loader(args: LoaderFunctionArgs) {
  const { userId } = await SessionService.requireUser(args);

  try {
    const lessonSlug = args.params.lessonSlug;
    invariant(lessonSlug, "Lesson slug is required");

    const { host } = new URL(args.request.url);
    const { canOpen } = await LessonAccessService.getAccess({ userId, host, lesson: { slug: lessonSlug } });
    if (!canOpen) {
      throw await Toasts.redirectWithError("/preview", {
        message: "This lesson is locked",
        description: "Complete the previous lessons and quizzes to unlock it.",
      });
    }

    const lesson = await LessonService.getBySlugWithContent(lessonSlug);
    return { lesson };
  } catch (error) {
    if (isResponseLike(error)) {
      throw error;
    }
    logger.error(`Error loading lesson data for slug ${args.params.lessonSlug}`, {
      lessonSlug: args.params.lessonSlug,
    });
    Sentry.captureException(error, { extra: { lessonSlug: args.params.lessonSlug, userId } });
    throw Responses.serverError();
  }
}

export default function Course() {
  const { lessonProgress } = useProgress();
  const { course } = useCourseData();
  const { lesson } = useLoaderData<typeof loader>();
  const hasAccess = useHasCourseAccess();
  const trackedStartRef = useRef(false);
  const trackedCompleteRef = useRef(false);

  const progress = useMemo(() => {
    return lessonProgress.find((p) => p.lessonId === lesson.id) ?? null;
  }, [lesson.id, lessonProgress]);

  const isTimed = Boolean(lesson.attributes.required_duration_in_seconds);

  useEffect(() => {
    if (trackedStartRef.current) return;
    trackedStartRef.current = true;
    void Analytics.trackEvent("Lesson Started", {
      lesson_id: lesson.id,
      lesson_slug: lesson.attributes.slug,
      lesson_title: lesson.attributes.title,
      course_id: course.id,
      course_title: course.attributes.title,
    });
  }, [course.attributes.title, course.id, lesson.attributes.slug, lesson.attributes.title, lesson.id]);

  useEffect(() => {
    if (trackedCompleteRef.current || !progress?.isCompleted) return;
    trackedCompleteRef.current = true;
    void Analytics.trackEvent("Lesson Completed", {
      lesson_id: lesson.id,
      lesson_slug: lesson.attributes.slug,
      lesson_title: lesson.attributes.title,
      course_id: course.id,
      course_title: course.attributes.title,
    });
  }, [
    course.attributes.title,
    course.id,
    lesson.attributes.slug,
    lesson.attributes.title,
    lesson.id,
    progress?.isCompleted,
  ]);

  return (
    <>
      <title>{`${lesson.attributes.title} | ${course.attributes.title}`}</title>
      <PageTitle>{lesson.attributes.title}</PageTitle>
      {hasAccess ? (
        <div className="my-4 lg:hidden">
          <LessonProgressBar
            duration={lesson.attributes.required_duration_in_seconds ?? 0}
            progress={progress?.durationInSeconds ?? 0}
          />
        </div>
      ) : null}
      <div className="mt-8">
        <LessonContentRenderer content={lesson.attributes.content} />
      </div>
      {!hasAccess ? (
        <div className="mt-12">
          <CoursePurchaseCTA title="Enroll to track your progress and unlock the full course." />
        </div>
      ) : !isTimed ? (
        <div className="mt-12 flex w-full justify-center">
          <MarkCompleteButton lessonId={lesson.id} isCompleted={Boolean(progress?.isCompleted)} />
        </div>
      ) : null}
    </>
  );
}

export function ErrorBoundary() {
  return <ErrorComponent />;
}
