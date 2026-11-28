import { expect, test } from "./fixtures/authenticated";
import { gotoHydrated } from "./helpers/hydration";
import { getCourseLayoutForE2E, resetProgressForUser } from "./helpers/progress";

/** For a buyer with no progress, the first lesson after lesson one that isn't a free preview is locked. */
async function getFirstLockedLesson() {
  const course = await getCourseLayoutForE2E();
  const [, ...laterLessons] = course.attributes.sections.flatMap((s) => s.lessons?.data ?? []);
  return laterLessons.find((l) => !l.attributes.allows_free_preview);
}

test.describe("Lesson locks (enrolled)", () => {
  test.beforeEach(async ({ userId }) => {
    await resetProgressForUser(userId);
  });

  test("opening a locked lesson by URL redirects to the overview", async ({ page }) => {
    const lesson = await getFirstLockedLesson();
    test.skip(!lesson, "No locked lessons for a new buyer");

    await gotoHydrated(page, `/${lesson!.attributes.slug}`);
    await expect(page).toHaveURL(/\/preview$/);
    await expect(page.getByText("This lesson is locked", { exact: true }).first()).toBeVisible();
  });

  test("progress can't be saved for a locked lesson", async ({ page }) => {
    const lesson = await getFirstLockedLesson();
    test.skip(!lesson, "No locked lessons for a new buyer");

    const response = await page.request.post("/api/progress", {
      form: { lessonId: String(lesson!.id), intent: "mark-complete" },
    });
    expect(response.status()).toBe(403);
  });

  test("free preview lessons are open to buyers regardless of order", async ({ page }) => {
    const course = await getCourseLayoutForE2E();
    const [, ...laterLessons] = course.attributes.sections.flatMap((s) => s.lessons?.data ?? []);
    const freeLesson = laterLessons.find((l) => l.attributes.allows_free_preview);
    test.skip(!freeLesson, "No free preview lessons after the first lesson");

    await gotoHydrated(page, `/${freeLesson!.attributes.slug}`);
    await expect(page.getByRole("heading", { name: freeLesson!.attributes.title, level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: /enroll to track your progress/i })).toHaveCount(0);
  });
});
