import { getLessonsInOrder, getLockedLessonIds } from "~/lib/utils";
import { CourseService } from "~/services/course.server";
import { ProgressService } from "~/services/progress.server";
import { UserCourseService } from "~/services/user-course.server";

export const LessonAccessService = {
  /**
   * Whether the user may open the lesson in the course served on `host`, and whether they bought that course.
   * Lessons outside the course are never openable.
   */
  async getAccess({
    userId,
    host,
    lesson,
  }: {
    userId: string;
    host: string;
    lesson: { id: number } | { slug: string };
  }) {
    const denied = { canOpen: false, hasPurchased: false };
    const linkedCourse = await CourseService.getByHost(host);
    if (!linkedCourse) return denied;

    const [course, hasPurchased, lessonProgress, quizProgress] = await Promise.all([
      CourseService.getFromCMSForCourseLayout(linkedCourse.strapiId),
      UserCourseService.hasPurchased(userId, linkedCourse.id),
      ProgressService.getAllLesson(userId),
      ProgressService.getAllQuiz(userId),
    ]);
    if (!course) return denied;

    const lessons = getLessonsInOrder({ course: course.data, progress: lessonProgress });
    const target = lessons.find((l) => ("id" in lesson ? l.id === lesson.id : l.slug === lesson.slug.toLowerCase()));
    if (!target) return denied;

    const lockedLessonIds = getLockedLessonIds({ course: course.data, lessons, quizProgress, hasAccess: hasPurchased });
    return { canOpen: !lockedLessonIds.has(target.id), hasPurchased };
  },
};
