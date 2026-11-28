import { expect, test } from "./fixtures/authenticated-unenrolled";
import { gotoHydrated } from "./helpers/hydration";
import { getCourseLayoutForE2E } from "./helpers/progress";

async function getLessons() {
  const course = await getCourseLayoutForE2E();
  const lessons = course.attributes.sections.flatMap((s) => s.lessons?.data ?? []);
  return {
    freeLessons: lessons.filter((l) => l.attributes.allows_free_preview),
    paidLessons: lessons.filter((l) => !l.attributes.allows_free_preview),
  };
}

test.describe("Free preview (not enrolled)", () => {
  test("only free preview lessons are open on the overview, labelled Preview", async ({ page }) => {
    const { freeLessons } = await getLessons();
    await page.goto("/preview");

    await expect(page.locator('li[data-locked="false"]')).toHaveCount(freeLessons.length);
    await expect(page.getByRole("link", { name: "Preview" })).toHaveCount(freeLessons.length);
    await expect(page.getByRole("link", { name: "Start" })).toHaveCount(0);
  });

  test("a free preview lesson opens without tracking progress", async ({ page }) => {
    const { freeLessons } = await getLessons();
    test.skip(freeLessons.length === 0, "No free preview lessons in the CMS");
    const lesson = freeLessons[0];

    await gotoHydrated(page, `/${lesson.attributes.slug}`);

    await expect(page.getByRole("heading", { name: lesson.attributes.title, level: 1 })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/${lesson.attributes.slug}$`));
    await expect(page.getByRole("heading", { name: /enroll to track your progress/i })).toBeVisible();
    await expect(page.getByRole("button", { name: "Mark Complete" })).toHaveCount(0);
    if (lesson.attributes.required_duration_in_seconds) {
      await expect(page.getByLabel("Previewing this lesson")).toBeVisible();
      await expect(page.getByLabel("Time remaining on this lesson")).toHaveCount(0);
    }
  });

  test("a paid lesson redirects to the overview", async ({ page }) => {
    const { paidLessons } = await getLessons();
    test.skip(paidLessons.length === 0, "Every lesson is a free preview");

    await page.goto(`/${paidLessons[0].attributes.slug}`);
    await expect(page).toHaveURL(/\/preview$/);
  });

  test("progress is not saved for a free preview lesson", async ({ page }) => {
    const { freeLessons } = await getLessons();
    test.skip(freeLessons.length === 0, "No free preview lessons in the CMS");

    const response = await page.request.post("/api/progress", {
      form: { lessonId: String(freeLessons[0].id), intent: "increment-duration" },
    });
    expect(response.status()).toBe(403);
  });
});
