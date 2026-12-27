import dayjs from "dayjs";
import { Link, LoaderFunctionArgs, useLoaderData } from "react-router";

import { UserCertificatesTable } from "~/components/admin/user-certificates-table";
import { ErrorComponent } from "~/components/error-component";
import { AdminButton } from "~/components/ui/admin-button";
import { Badge } from "~/components/ui/badge";
import { Card, CardTitle } from "~/components/ui/card";
import { useAdminUserData } from "~/hooks/useAdminUserData";
import { createLogger } from "~/integrations/logger.server";
import { Sentry } from "~/integrations/sentry";
import { isResponseLike, Responses } from "~/lib/responses.server";
import { CourseService } from "~/services/course.server";
import { SessionService } from "~/services/session.server";
import { UserCourseService } from "~/services/user-course.server";

const logger = createLogger("Routes.AdminUserCourses");

export async function loader(args: LoaderFunctionArgs) {
  await SessionService.requireAdmin(args);

  const id = args.params.id;
  if (!id) {
    logger.error("User ID not found in request params");
    throw Responses.notFound();
  }

  try {
    const [userCourses, cmsCourses] = await Promise.all([UserCourseService.getAllForAdmin(id), CourseService.getAll()]);

    if (!cmsCourses.length) {
      logger.error("No CMS courses found");
      throw Responses.serverError();
    }

    if (!userCourses.length) {
      return { courses: [] };
    }

    // TODO: Maybe do this whole call on its own to reduce data load for all the other places we need userCourses with less data
    // oxlint-disable-next-line oxc/no-map-spread
    const courses = userCourses.map((dbCourse) => {
      const cmsCourse = cmsCourses.find((course) => course.id === dbCourse.course.strapiId);
      return {
        ...dbCourse,
        title: cmsCourse?.attributes.title,
        description: cmsCourse?.attributes.description,
      };
    });

    return { courses };
  } catch (error) {
    if (isResponseLike(error)) {
      throw error;
    }
    Sentry.captureException(error);
    logger.error(`Failed to load user ${id} courses`, { userId: id });
    throw Responses.serverError();
  }
}

export default function AdminUserCourses() {
  const { user: layoutUser } = useAdminUserData();
  const { courses } = useLoaderData<typeof loader>();

  return (
    <>
      <title>User Courses | Plumb Media & Education</title>
      <h1 className="sr-only">Courses</h1>
      {courses.length === 0 ? (
        <p className="text-base">{layoutUser.firstName} is not currently enrolled in any courses</p>
      ) : null}
      <ul className="flex max-w-screen-lg flex-col gap-4">
        {courses.map((course) => (
          <li key={course.id}>
            <Card>
              <div className="flex flex-wrap items-start justify-between gap-4 p-4 sm:p-6">
                <div>
                  <CardTitle className="text-lg">{course.title}</CardTitle>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                    <Badge variant={course.isCompleted ? "success" : "outline"}>
                      {course.isCompleted ? "Complete" : "In progress"}
                    </Badge>
                    <span>Purchased {dayjs(course.createdAt).format("M/D/YY")}</span>
                    {course.completedAt ? <span>Completed {dayjs(course.completedAt).format("M/D/YY")}</span> : null}
                  </div>
                </div>
                <AdminButton variant="outline" asChild>
                  <Link to={course.courseId}>View Progress</Link>
                </AdminButton>
              </div>
              <section aria-label="Certificates" className="border-t px-2 py-2 sm:px-4">
                {course.certificates.length > 0 ? (
                  <UserCertificatesTable
                    certificates={course.certificates}
                    managePath={`../certificate/${course.courseId}`}
                  />
                ) : (
                  <p className="px-2 py-2 text-sm text-muted-foreground">No certificate issued yet.</p>
                )}
              </section>
            </Card>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ErrorBoundary() {
  return <ErrorComponent />;
}
