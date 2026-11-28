import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("~/services/course.server", () => ({
  CourseService: { getByHost: vi.fn(), getFromCMSForCourseLayout: vi.fn() },
}));
vi.mock("~/services/user-course.server", () => ({ UserCourseService: { hasPurchased: vi.fn() } }));
vi.mock("~/services/progress.server", () => ({
  ProgressService: { getAllLesson: vi.fn(), getAllQuiz: vi.fn() },
}));

import { CourseService } from "~/services/course.server";
import { ProgressService } from "~/services/progress.server";
import { UserCourseService } from "~/services/user-course.server";

import { LessonAccessService } from "./lesson-access.server";

const lesson = (id: number, allowsFreePreview = false) => ({
  id,
  attributes: {
    slug: `lesson-${id}`,
    uuid: `uuid-${id}`,
    title: "",
    has_video: false,
    allows_free_preview: allowsFreePreview,
  },
});

function setup({ hasAccess }: { hasAccess: boolean }) {
  vi.mocked(CourseService.getByHost).mockResolvedValue({ id: "course-1", strapiId: 1 } as never);
  vi.mocked(CourseService.getFromCMSForCourseLayout).mockResolvedValue({
    data: { id: 1, attributes: { sections: [{ id: 1, lessons: { data: [lesson(1), lesson(2), lesson(3, true)] } }] } },
  } as never);
  vi.mocked(UserCourseService.hasPurchased).mockResolvedValue(hasAccess);
  vi.mocked(ProgressService.getAllLesson).mockResolvedValue([]);
  vi.mocked(ProgressService.getAllQuiz).mockResolvedValue([]);
}

const getAccess = (lessonRef: { id: number } | { slug: string }) =>
  LessonAccessService.getAccess({ userId: "user-1", host: "example.com", lesson: lessonRef });

describe("LessonAccessService.getAccess", () => {
  beforeEach(() => vi.clearAllMocks());

  it("denies everything when no course is served on the host", async () => {
    setup({ hasAccess: true });
    vi.mocked(CourseService.getByHost).mockResolvedValue(null);
    expect(await getAccess({ id: 1 })).toEqual({ canOpen: false, hasPurchased: false });
  });

  it("denies a lesson outside the course", async () => {
    setup({ hasAccess: true });
    expect((await getAccess({ id: 99 })).canOpen).toBe(false);
  });

  it("applies sequential locks for buyers, matching slugs case-insensitively", async () => {
    setup({ hasAccess: true });
    expect(await getAccess({ slug: "LESSON-1" })).toEqual({ canOpen: true, hasPurchased: true });
    expect((await getAccess({ id: 2 })).canOpen).toBe(false);
  });

  it("only opens free preview lessons for non-buyers", async () => {
    setup({ hasAccess: false });
    expect((await getAccess({ id: 1 })).canOpen).toBe(false);
    expect(await getAccess({ slug: "lesson-3" })).toEqual({ canOpen: true, hasPurchased: false });
  });
});
