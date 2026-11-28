import { isClerkAPIResponseError } from "@clerk/shared/error";

import { UserRole } from "~/config";
import { clerkClient } from "~/integrations/clerk.server";
import { db } from "~/integrations/db.server";
import { createLogger } from "~/integrations/logger.server";
import { Sentry } from "~/integrations/sentry";
import { AuthService } from "~/services/auth.server";
import { PaymentService } from "~/services/payment.server";
import { UserCourseService } from "~/services/user-course.server";

const logger = createLogger("UserService");

export const UserService = {
  /**
   * Gets the full user object from Clerk.
   * Should be used sparingly due to rate limits.
   * For most cases use SessionService.getUser().
   */
  async getById(id: string) {
    try {
      const [user, userCourses] = await Promise.all([
        clerkClient.users.getUser(id),
        UserCourseService.getAllByUserId(id),
      ]);
      return {
        id: user.id,
        courses: userCourses,
        firstName: user.firstName!,
        lastName: user.lastName!,
        email: user.primaryEmailAddress!.emailAddress,
        phone: user.primaryPhoneNumber?.phoneNumber,
        isActive: !user.locked,
        publicMetadata: user.publicMetadata,
      };
    } catch (error) {
      if (isClerkAPIResponseError(error) && error.status === 404) {
        logger.warn(`User with ID ${id} not found in Clerk`);
        return null;
      }
      Sentry.captureException(error);
      logger.error(`Failed to get user by ID ${id}`, { userId: id });
      throw error;
    }
  },

  /**
   * Runs from both the `user.created` webhook and e2e setup, in either order, so it only defaults
   * metadata that isn't set yet. Overwriting would demote a user promoted before the webhook lands.
   * Throws Clerk's 404 uncaptured when the user is already deleted (e.g. e2e teardown beat the webhook).
   */
  async linkToStripe(userId: string) {
    try {
      const existing = await clerkClient.users.getUser(userId);
      const stripeCustomer = await PaymentService.upsertCustomer(userId);
      const user = await AuthService.updatePublicMetadata(userId, {
        role: UserRole.USER,
        stripeVerificationSessionId: null,
        isIdentityVerified: false,
        ...existing.publicMetadata,
        stripeCustomerId: stripeCustomer.id,
      });
      logger.info(`Metadata saved for user ${user.id}`);
      return user;
    } catch (error) {
      if (isClerkAPIResponseError(error) && error.status === 404) {
        throw error;
      }
      Sentry.captureException(error);
      logger.error("Failed to create Stripe user", { userId });
      throw error;
    }
  },

  async delete(userId: string) {
    try {
      return await db.$transaction([
        db.userQuizProgress.deleteMany({ where: { userId } }),
        db.userLessonProgress.deleteMany({ where: { userId } }),
        db.userCourse.deleteMany({ where: { userId } }),
      ]);
    } catch (error) {
      Sentry.captureException(error);
      logger.error("Failed to delete user data", { userId });
      throw error;
    }
  },
};
