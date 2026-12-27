import { db } from "~/integrations/db.server";
import { createLogger } from "~/integrations/logger.server";
import { Sentry } from "~/integrations/sentry";
import { adminCertificateListQuery, certificateListQuery } from "~/services/certificate.server";

const logger = createLogger("UserCourseService");

export const UserCourseService = {
  getAllByUserId: async (userId: string) => {
    logger.debug("Fetching user courses", { userId });
    try {
      return await db.userCourse.findMany({
        select: {
          id: true,
          courseId: true,
          isCompleted: true,
          completedAt: true,
          createdAt: true,
          certificates: certificateListQuery,
          course: {
            select: {
              strapiId: true,
            },
          },
        },
        where: { userId },
      });
    } catch (error) {
      Sentry.captureException(error);
      logger.error("Failed to fetch user courses", { userId });
      throw error;
    }
  },

  getAllForAdmin: async (userId: string) => {
    return db.userCourse.findMany({
      select: {
        id: true,
        courseId: true,
        isCompleted: true,
        completedAt: true,
        createdAt: true,
        certificates: adminCertificateListQuery,
        course: { select: { strapiId: true } },
      },
      where: { userId },
    });
  },

  hasPurchased: async (userId: string, courseId: string) => {
    const userCourse = await db.userCourse.findUnique({
      where: { userId_courseId: { userId, courseId } },
      select: { id: true },
    });
    return Boolean(userCourse);
  },

  getByUserIdAndCourseIdWithCertificate: async (userId: string, courseId: string) => {
    logger.debug(`Fetching course ${courseId} with certificate`, { userId });
    try {
      return await db.userCourse.findUnique({
        where: { userId_courseId: { userId, courseId } },
        select: {
          id: true,
          certificates: certificateListQuery,
          isCompleted: true,
          completedAt: true,
        },
      });
    } catch (error) {
      Sentry.captureException(error);
      logger.error(`Failed to fetch course ${courseId}`, { userId, courseId });
      throw error;
    }
  },

  enrollUser: async (userId: string, courseId: string) => {
    try {
      const course = await db.userCourse.create({ data: { userId, courseId } });
      logger.info(`Successfully enrolled in course ${courseId}`, { userId });
      return course;
    } catch (error) {
      Sentry.captureException(error);
      logger.error(`Failed to enroll in course ${courseId}`, { userId, courseId });
      throw error;
    }
  },
};
