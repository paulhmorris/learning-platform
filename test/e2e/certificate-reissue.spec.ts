import { test as userTest } from "./fixtures/authenticated";
import { test as adminTest, expect } from "./fixtures/authenticated-admin";
import {
  cleanupCertificateDataForUser,
  deleteAllocationsByPrefix,
  seedIssuedCertificate,
  seedReissuedCertificate,
  uniqueNumberPrefix,
} from "./helpers/certificates";
import { gotoHydrated } from "./helpers/hydration";

adminTest.describe("Reissued certificates in admin", () => {
  adminTest("lists both certificates and only offers changes to the current one", async ({ page, userId }) => {
    const prefix = uniqueNumberPrefix();
    const numbers = { original: `${prefix}800`, replacement: `${prefix}801` };
    const { courseId } = await seedReissuedCertificate(userId, numbers);

    try {
      await gotoHydrated(page, `/admin/users/${userId}/courses`);

      const current = page
        .getByRole("row")
        .filter({ has: page.getByRole("cell", { name: numbers.replacement, exact: true }) });
      await expect(current.getByText("Current")).toBeVisible();
      await expect(current.getByText("Not yet")).toBeVisible();
      await expect(current.getByRole("link", { name: `Edit certificate ${numbers.replacement}` })).toBeVisible();
      await expect(current.getByRole("link", { name: "Void & Reissue" })).toBeVisible();

      const voided = page
        .getByRole("row")
        .filter({ has: page.getByRole("cell", { name: numbers.original, exact: true }) });
      await expect(voided.getByText(`Court name correction, replaced by ${numbers.replacement}`)).toBeVisible();
      await expect(voided.getByRole("link")).toHaveCount(1);
      await expect(voided.getByRole("link", { name: `View certificate ${numbers.original}` })).toHaveAttribute(
        "href",
        new RegExp(`/e2e/${numbers.original}\\.png$`),
      );
    } finally {
      await cleanupCertificateDataForUser(userId);
      await deleteAllocationsByPrefix(courseId, prefix);
    }
  });

  adminTest("regenerates the file of an exported certificate", async ({ page, userId }) => {
    const prefix = uniqueNumberPrefix();
    const { courseId } = await seedIssuedCertificate(userId, { number: `${prefix}802`, isExported: true });

    // Stopped before the server, which would queue a real job.
    await page.route(`**/certificate/${courseId}*`, (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );

    try {
      await gotoHydrated(page, `/admin/users/${userId}/certificate/${courseId}`);

      const submission = page.waitForRequest(
        (request) => request.method() === "POST" && request.url().includes(courseId),
      );
      await page.getByRole("button", { name: "Regenerate File" }).click();

      expect((await submission).postData()).toContain("regenerate");
    } finally {
      await cleanupCertificateDataForUser(userId);
      await deleteAllocationsByPrefix(courseId, prefix);
    }
  });

  adminTest("does not offer to regenerate a certificate that can still be edited", async ({ page, userId }) => {
    const prefix = uniqueNumberPrefix();
    const { courseId } = await seedIssuedCertificate(userId, { number: `${prefix}803` });

    try {
      await gotoHydrated(page, `/admin/users/${userId}/certificate/${courseId}`);

      await expect(page.getByRole("button", { name: "Save and Regenerate" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Regenerate File" })).toBeHidden();
    } finally {
      await cleanupCertificateDataForUser(userId);
      await deleteAllocationsByPrefix(courseId, prefix);
    }
  });
});

userTest.describe("Reissued certificates in the student's account", () => {
  userTest("lists the current certificate above the voided one", async ({ page, userId }) => {
    const prefix = uniqueNumberPrefix();
    const numbers = { original: `${prefix}804`, replacement: `${prefix}805` };
    const { courseId } = await seedReissuedCertificate(userId, numbers);

    try {
      await gotoHydrated(page, "/account/courses");

      const certificates = page.getByRole("list", { name: "Certificates" }).getByRole("listitem");
      await expect(certificates).toHaveCount(2);

      for (const [index, number, status] of [
        [0, numbers.replacement, "Current"],
        [1, numbers.original, "Voided"],
      ] as const) {
        const certificate = certificates.nth(index);
        await expect(certificate).toContainText(`#${number}`);
        await expect(certificate).toContainText(status);
        await expect(certificate.getByRole("link", { name: "View Certificate" })).toHaveAttribute(
          "href",
          new RegExp(`/e2e/${number}\\.png$`),
        );
      }
    } finally {
      await cleanupCertificateDataForUser(userId);
      await deleteAllocationsByPrefix(courseId, prefix);
    }
  });
});
