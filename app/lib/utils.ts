import type { Attribute } from "@strapi/types";
import { ClassValue, clsx } from "clsx";
import { Params } from "react-router";
import { StrapiResponse } from "strapi-sdk-js";
import { twMerge } from "tailwind-merge";

import { IconCameraFilled, IconClipboard } from "~/components/icons";
import { UserLessonProgress, UserQuizProgress } from "~/generated/prisma/browser";
import { APIResponseData } from "~/types/utils";

export function cn(...inputs: Array<ClassValue>) {
  return twMerge(clsx(inputs));
}

export function getSearchParam(param: string, request: Request) {
  const url = new URL(request.url);
  return url.searchParams.get(param);
}

export function getAllSearchParams(param: string, request: Request) {
  const url = new URL(request.url);
  return url.searchParams.getAll(param);
}

export function getAssetUrl(key: string | null) {
  const baseUrl = typeof window === "undefined" ? process.env.ASSETS_URL : window.ENV.ASSETS_URL;
  return `${baseUrl}/${key}`;
}

export function getStrapiImgSrcSetAndSizes(formats: Attribute.JsonValue | undefined) {
  if (!formats) {
    return {
      srcSet: "",
      sizes: "",
    };
  }

  return {
    srcSet: Object.entries(formats)
      .map(([_key, value]) => {
        if ("url" in value && "width" in value) {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          return `${value.url} ${value.width}w`;
        }
      })
      .join(", "),
    sizes: Object.entries(formats)
      .map(([_key, value]) => {
        if ("url" in value && "width" in value) {
          // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
          return `(max-width: ${value.width}px) ${value.width}px`;
        }
      })
      .join(", "),
  };
}

export function valueIsNotNullishOrZero<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined && value !== 0;
}

export function formatSeconds(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;

  return `${minutes}:${remainingSeconds.toString().padStart(2, "0")}`;
}

export function normalizeSeconds(seconds: number) {
  if (seconds <= 3600) {
    return `${Math.floor(seconds / 60)} min`;
  } else {
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    return `${hours} hr${hours === 1 ? "" : "s"} ${minutes} min`;
  }
}

export function hexToPartialHSL(H: string | undefined) {
  if (!H) {
    return null;
  }
  // Convert hex to RGB first
  let r: string | number = 0,
    g: string | number = 0,
    b: string | number = 0;
  if (H.length == 4) {
    r = parseInt("0x" + H[1] + H[1]);
    g = parseInt("0x" + H[2] + H[2]);
    b = parseInt("0x" + H[3] + H[3]);
  } else if (H.length == 7) {
    r = parseInt("0x" + H[1] + H[2]);
    g = parseInt("0x" + H[3] + H[4]);
    b = parseInt("0x" + H[5] + H[6]);
  }

  // Then to HSL
  r /= 255;
  g /= 255;
  b /= 255;
  const cmin = Math.min(r, g, b),
    cmax = Math.max(r, g, b),
    delta = cmax - cmin;

  let h = 0,
    s = 0,
    l = 0;

  if (delta == 0) h = 0;
  else if (cmax == r) h = ((g - b) / delta) % 6;
  else if (cmax == g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;

  h = Math.round(h * 60);

  if (h < 0) h += 360;

  l = (cmax + cmin) / 2;
  s = delta == 0 ? 0 : delta / (1 - Math.abs(2 * l - 1));
  s = +(s * 100).toFixed(1);
  l = +(l * 100).toFixed(1);

  return `${h} ${s}% ${l}%`;
}

export function getLessonAttributes(lesson: APIResponseData<"api::lesson.lesson">) {
  const { has_video: hasVideo } = lesson.attributes;
  const isTimed =
    typeof lesson.attributes.required_duration_in_seconds !== "undefined" &&
    lesson.attributes.required_duration_in_seconds > 0;
  const durationInMinutes = isTimed ? Math.ceil((lesson.attributes.required_duration_in_seconds ?? 0) / 60) : 0;
  const Icon = hasVideo ? IconCameraFilled : IconClipboard;

  return { hasVideo, isTimed, durationInMinutes, Icon, title: lesson.attributes.title, slug: lesson.attributes.slug };
}

interface GetPreviewValueArgs {
  lessons: Array<LessonInOrder>;
  course: APIResponseData<"api::course.course">;
  quizProgress: Array<Pick<UserQuizProgress, "quizId" | "isCompleted">>;
  lessonProgress: Array<Pick<UserLessonProgress, "lessonId" | "isCompleted" | "durationInSeconds">>;
}
type GetPreviewValuesReturn = {
  nextQuiz: APIResponseData<"api::quiz.quiz"> | null;
  courseIsTimed: boolean;
  nextLessonIndex: number;
  isCourseCompleted: boolean;
  totalProgressInSeconds: number;
  totalDurationInSeconds: number;
};
/** The first unpassed quiz, if it comes before every incomplete lesson. */
function getNextQuiz({ course, lessons, quizProgress }: Omit<GetPreviewValueArgs, "lessonProgress">) {
  for (const section of course.attributes.sections) {
    if (lessons.some((l) => l.sectionId === section.id && !l.isCompleted)) return null;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const quiz = section.quiz?.data;
    if (quiz && !quizProgress.some((p) => p.quizId === quiz.id && p.isCompleted)) return quiz;
  }
  return null;
}

export function getPreviewValues(data: GetPreviewValueArgs): GetPreviewValuesReturn {
  const { lessons, course, quizProgress, lessonProgress } = data;
  const isCourseCompleted =
    lessons.every((l) => l.isCompleted) &&
    course.attributes.sections.every(
      (s) => !s.quiz?.data || quizProgress.some((p) => p.quizId === s.quiz?.data.id && p.isCompleted),
    );

  const nextLessonIndex = lessons.findIndex((l) => !l.isCompleted);
  const nextQuiz = getNextQuiz({ course, lessons, quizProgress });

  // Calculate total progress and duration in seconds, or number of lessons and quizzes
  const numberOfLessons = lessons.length;
  const numberOfQuizzes = course.attributes.sections.filter((s) => s.quiz?.data).length;
  const completedLessonCount = lessons.filter((l) => l.isCompleted).length;
  const completedQuizCount = quizProgress.filter((p) => p.isCompleted).length;

  const totalQuizDurationInSeconds = course.attributes.sections.reduce((acc, curr) => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const quizDuration = curr.quiz?.data?.attributes.required_duration_in_seconds ?? 0;
    return acc + quizDuration;
  }, 0);

  const completedQuizDurationInSeconds = course.attributes.sections.reduce((acc, curr) => {
    const quiz = curr.quiz?.data;
    if (!quiz || !quizProgress.some((p) => p.quizId === quiz.id && p.isCompleted)) return acc;
    return acc + (quiz.attributes.required_duration_in_seconds ?? 0);
  }, 0);

  const courseIsTimed = lessons.some((l) => l.isTimed);
  const totalProgressInSeconds = courseIsTimed
    ? lessonProgress.reduce((acc, curr) => acc + (curr.durationInSeconds ?? 0), 0) + completedQuizDurationInSeconds
    : completedLessonCount + completedQuizCount;
  const totalLessonDurationInSeconds = courseIsTimed
    ? lessons.reduce((acc, curr) => acc + (curr.requiredDurationInSeconds ?? 0), 0)
    : numberOfLessons + numberOfQuizzes;

  return {
    nextQuiz,
    courseIsTimed,
    nextLessonIndex,
    isCourseCompleted,
    totalProgressInSeconds,
    totalDurationInSeconds: totalLessonDurationInSeconds + totalQuizDurationInSeconds,
  };
}

interface GetCourseLayoutValueArgs extends GetPreviewValueArgs {
  params: Readonly<Params<string>>;
}
type GetCourseLayoutReturn = {
  nextLesson: LessonInOrder;
  activeLesson: LessonInOrder | null;
  isQuizActive: boolean;
  activeSection?: APIResponseData<"api::course.course">["attributes"]["sections"][number];
  courseIsTimed: boolean;
  isCourseCompleted: boolean;
  activeQuizProgress: Pick<UserQuizProgress, "quizId" | "isCompleted"> | undefined;
  activeLessonProgress: Pick<UserLessonProgress, "lessonId" | "isCompleted" | "durationInSeconds"> | undefined;
  totalProgressInSeconds: number;
  totalDurationInSeconds: number;
};

export function getCourseLayoutValues(data: GetCourseLayoutValueArgs): GetCourseLayoutReturn {
  const { lessons, course, quizProgress, lessonProgress, params } = data;
  const { sections } = course.attributes;
  const isCourseCompleted =
    lessons.every((l) => l.isCompleted) &&
    sections.every((s) => !s.quiz?.data || quizProgress.some((p) => p.quizId === s.quiz?.data.id && p.isCompleted));

  const nextLessonIndex = lessons.findIndex((l) => !l.isCompleted);
  const nextLesson = lessons[nextLessonIndex] ?? lessons[0];

  const isQuizActive = Boolean(params.quizId);

  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  const activeQuiz = sections.find((s) => s.quiz?.data?.id === Number(params.quizId))?.quiz ?? null;
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  const activeQuizProgress = quizProgress.find((p) => p.quizId === activeQuiz?.data?.id);

  const activeLesson = lessons.find((l) => l.slug === params.lessonSlug) ?? null;
  const activeLessonProgress = lessonProgress.find((p) => p.lessonId === activeLesson?.id);
  const activeSection = activeQuiz
    ? // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
      sections.find((s) => s.quiz?.data?.attributes.uuid === activeQuiz.data?.attributes.uuid)
    : (sections.find((s) => s.id === activeLesson?.sectionId) ?? sections[0]);

  const numberOfLessons = lessons.length;
  const numberOfQuizzes = course.attributes.sections.filter((s) => s.quiz?.data).length;
  const completedLessonCount = lessons.filter((l) => l.isCompleted).length;
  const completedQuizCount = quizProgress.filter((p) => p.isCompleted).length;

  const courseIsTimed = lessons.some((l) => l.isTimed);

  const totalQuizDurationInSeconds = course.attributes.sections.reduce((acc, curr) => {
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const quizDuration = curr.quiz?.data?.attributes.required_duration_in_seconds ?? 0;
    return acc + quizDuration;
  }, 0);

  const completedQuizDurationInSeconds = course.attributes.sections.reduce((acc, curr) => {
    const quiz = curr.quiz?.data;
    if (!quiz || !quizProgress.some((p) => p.quizId === quiz.id && p.isCompleted)) return acc;
    return acc + (quiz.attributes.required_duration_in_seconds ?? 0);
  }, 0);

  const totalProgressInSeconds = courseIsTimed
    ? lessonProgress.reduce((acc, curr) => acc + (curr.durationInSeconds ?? 0), 0) + completedQuizDurationInSeconds
    : completedLessonCount + completedQuizCount;
  const totalLessonDurationInSeconds = courseIsTimed
    ? lessons.reduce((acc, curr) => acc + (curr.requiredDurationInSeconds ?? 0), 0)
    : numberOfLessons + numberOfQuizzes;

  return {
    nextLesson,
    activeLesson,
    isQuizActive,
    activeSection,
    courseIsTimed,
    isCourseCompleted,
    activeQuizProgress,
    activeLessonProgress,
    totalProgressInSeconds,
    totalDurationInSeconds: totalLessonDurationInSeconds + totalQuizDurationInSeconds,
  };
}

export function getLessonsInOrder(data: {
  course: StrapiResponse<APIResponseData<"api::course.course">>["data"];
  progress: Array<Pick<UserLessonProgress, "lessonId" | "isCompleted" | "durationInSeconds">>;
}): Array<LessonInOrder> {
  return data.course.attributes.sections.flatMap((section) => {
    return (
      section.lessons?.data.map((l) => {
        const lessonProgress = data.progress.find((p) => p.lessonId === l.id);
        return {
          id: l.id,
          uuid: l.attributes.uuid,
          slug: l.attributes.slug.toLowerCase(),
          title: l.attributes.title,
          sectionId: section.id,
          sectionTitle: section.title,
          isCompleted: lessonProgress?.isCompleted ?? false,
          isTimed: Boolean(l.attributes.required_duration_in_seconds && l.attributes.required_duration_in_seconds > 0),
          hasVideo: l.attributes.has_video,
          allowsFreePreview: Boolean(l.attributes.allows_free_preview),
          requiredDurationInSeconds: l.attributes.required_duration_in_seconds,
          progressDuration: lessonProgress?.durationInSeconds,
        };
      }) ?? []
    );
  });
}

export type LessonInOrder = {
  id: number;
  uuid: string | undefined;
  slug: string;
  title: string;
  sectionId: number;
  sectionTitle: string;
  isCompleted: boolean;
  isTimed: boolean;
  hasVideo: boolean;
  allowsFreePreview: boolean;
  requiredDurationInSeconds: number | undefined;
  progressDuration: number | null | undefined;
};

/**
 * Lessons unlock in course order: each needs every earlier lesson and every earlier section's quiz completed.
 * Free preview lessons are open to everyone, and completed lessons stay open to buyers.
 */
export function getLockedLessonIds(data: {
  course: StrapiResponse<APIResponseData<"api::course.course">>["data"];
  lessons: Array<LessonInOrder>;
  quizProgress: Array<Pick<UserQuizProgress, "quizId" | "isCompleted">>;
  hasAccess: boolean;
}) {
  const { course, lessons, quizProgress, hasAccess } = data;
  const locked = new Set<number>();
  const seen = new Set<number>();
  let isBlocked = !hasAccess;

  for (const section of course.attributes.sections) {
    for (const lesson of lessons.filter((l) => l.sectionId === section.id)) {
      // A lesson reused in several sections is judged at its first position.
      if (seen.has(lesson.id)) continue;
      seen.add(lesson.id);
      const isOpen = lesson.allowsFreePreview || (hasAccess && (lesson.isCompleted || !isBlocked));
      if (!isOpen) locked.add(lesson.id);
      if (!lesson.isCompleted) isBlocked = true;
    }

    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    const quizId = section.quiz?.data?.id;
    if (quizId && !quizProgress.some((p) => p.quizId === quizId && p.isCompleted)) {
      isBlocked = true;
    }
  }

  return locked;
}
