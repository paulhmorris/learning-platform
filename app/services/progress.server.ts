import { db } from "~/integrations/db.server";
import { createLogger } from "~/integrations/logger.server";
import { SUBMIT_INTERVAL_MS } from "~/routes/api.progress";

const logger = createLogger("ProgressService");

export const ProgressService = {
  async incrementProgress(userId: string, lessonId: number) {
    const progress = await db.userLessonProgress.upsert({
      where: { userId_lessonId: { userId, lessonId } },
      create: { userId, lessonId, durationInSeconds: SUBMIT_INTERVAL_MS / 1_000 },
      update: { durationInSeconds: { increment: SUBMIT_INTERVAL_MS / 1_000 } },
    });
    logger.debug(`Incremented progress to ${progress.durationInSeconds} seconds`, { userId, lessonId });
    return progress;
  },

  async getByLessonId(userId: string, lessonId: number) {
    return db.userLessonProgress.findUnique({ where: { userId_lessonId: { lessonId, userId } } });
  },

  async getByQuizId(userId: string, quizId: number) {
    return db.userQuizProgress.findUnique({ where: { userId_quizId: { userId, quizId } } });
  },

  async getAllLesson(userId: string) {
    return db.userLessonProgress.findMany({
      select: { isCompleted: true, durationInSeconds: true, lessonId: true },
      where: { userId },
    });
  },

  async getAllQuiz(userId: string) {
    return db.userQuizProgress.findMany({
      select: { isCompleted: true, score: true, quizId: true },
      where: { userId },
    });
  },

  async resetAllLesson(userId: string) {
    logger.info("Resetting all lesson progress", { userId });
    return db.userLessonProgress.deleteMany({ where: { userId } });
  },

  async resetLesson(lessonId: number, userId: string) {
    logger.info(`Resetting lesson ${lessonId} progress`, { userId, lessonId });
    return db.userLessonProgress.delete({
      where: {
        userId_lessonId: { lessonId, userId },
      },
    });
  },

  async updateProgress(data: {
    lessonId: number;
    userId: string;
    durationInSeconds: number;
    requiredDurationInSeconds: number;
  }) {
    logger.debug(`Updating lesson ${data.lessonId} progress (duration: ${data.durationInSeconds}s)`, {
      userId: data.userId,
    });
    return db.userLessonProgress.upsert({
      where: {
        userId_lessonId: { userId: data.userId, lessonId: data.lessonId },
      },
      create: {
        userId: data.userId,
        lessonId: data.lessonId,
        isCompleted: data.durationInSeconds >= data.requiredDurationInSeconds,
        durationInSeconds: data.durationInSeconds,
      },
      update: {
        durationInSeconds: data.durationInSeconds,
        isCompleted: data.durationInSeconds >= data.requiredDurationInSeconds,
      },
    });
  },

  async markComplete(data: { lessonId: number; userId: string; requiredDurationInSeconds?: number }) {
    const progress = await db.userLessonProgress.upsert({
      where: {
        userId_lessonId: { lessonId: data.lessonId, userId: data.userId },
      },
      create: {
        lessonId: data.lessonId,
        userId: data.userId,
        durationInSeconds: data.requiredDurationInSeconds,
        isCompleted: true,
      },
      update: {
        durationInSeconds: data.requiredDurationInSeconds,
        isCompleted: true,
      },
    });
    logger.info(`Marked lesson ${data.lessonId} as complete`, { userId: data.userId, lessonId: data.lessonId });
    return progress;
  },
};
