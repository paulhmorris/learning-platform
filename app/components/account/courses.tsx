import dayjs from "dayjs";

import { CertificateList } from "~/components/common/certificate-list";
import { AdminButton } from "~/components/ui/admin-button";
import { Badge } from "~/components/ui/badge";
import { Card, CardDescription, CardFooter, CardHeader, CardTitle } from "~/components/ui/card";
import type { loader } from "~/routes/account.$";

type Props = {
  courses: Awaited<ReturnType<typeof loader>>["courses"];
};

export function AccountCourses(props: Props) {
  const { courses } = props;

  return (
    <>
      <h1 className="sr-only">Courses</h1>
      <p className="text-sm">
        {courses.length > 0
          ? "You are enrolled in the following courses"
          : "You are not currently enrolled in any courses"}
      </p>
      <ul className="mt-4">
        {courses.map((course) => {
          return (
            <li key={course.createdAt.getTime()}>
              <Card>
                <CardHeader>
                  <CardTitle>{course.title}</CardTitle>
                  <div className="flex items-center gap-1 text-muted-foreground">
                    <Badge variant={course.isCompleted ? "success" : "outline"}>
                      {course.isCompleted ? "Complete" : "Incomplete"}
                    </Badge>
                    <Badge variant="outline">Purchased {dayjs(course.createdAt).format("M/D/YY")}</Badge>
                    {course.completedAt ? (
                      <Badge variant="success">Completed {dayjs(course.completedAt).format("M/D/YY")}</Badge>
                    ) : null}
                  </div>
                  <CardDescription className="line-clamp-3">{course.description}</CardDescription>
                  <CertificateList certificates={course.certificates} />
                </CardHeader>
                <CardFooter>
                  <AdminButton asChild>
                    <a
                      href={new URL("/preview", `https://${course.course.host}`).toString()}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Go to Course
                    </a>
                  </AdminButton>
                </CardFooter>
              </Card>
            </li>
          );
        })}
      </ul>
    </>
  );
}
