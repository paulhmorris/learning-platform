import { render, screen, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, it } from "vitest";

import { AccountCourses } from "./courses";

function makeCourse(overrides: Partial<{ isCompleted: boolean; completedAt: Date; certificates: Array<object> }> = {}) {
  return {
    id: 160,
    title: "Hip Hop Driving",
    description: "Learn to drive with hip hop music.",
    isCompleted: false,
    completedAt: null,
    createdAt: new Date("2024-01-01"),
    course: { id: "course_1", strapiId: 1, host: "hiphopdriving.com" },
    certificates: [],
    ...overrides,
  };
}

function renderWithRouter(props: Parameters<typeof AccountCourses>[0]) {
  const Stub = createRoutesStub([
    {
      path: "/",
      Component: () => <AccountCourses {...props} />,
      HydrateFallback: () => null,
    },
  ]);
  return render(<Stub />);
}

describe("AccountCourses", () => {
  it("shows a message when no courses are enrolled", () => {
    renderWithRouter({ courses: [] });
    expect(screen.getByText("You are not currently enrolled in any courses")).toBeInTheDocument();
  });

  it("shows enrolled message when courses exist", () => {
    renderWithRouter({ courses: [makeCourse()] as any });
    expect(screen.getByText("You are enrolled in the following courses")).toBeInTheDocument();
  });

  it("renders Complete badge when course is completed", () => {
    renderWithRouter({ courses: [makeCourse({ isCompleted: true })] as any });
    expect(screen.getByText("Complete")).toBeInTheDocument();
  });

  it("renders Incomplete badge when course is not completed", () => {
    renderWithRouter({ courses: [makeCourse({ isCompleted: false })] as any });
    expect(screen.getByText("Incomplete")).toBeInTheDocument();
  });

  it("lists the voided certificate alongside its replacement", () => {
    (window as any).ENV = { ASSETS_URL: "https://assets.example.com" };
    const courses = [
      makeCourse({
        isCompleted: true,
        completedAt: new Date("2024-06-01"),
        certificates: [
          { id: 2, number: "101", issuedAt: new Date("2024-06-05"), s3Key: "certs/new.png", replacedBy: null },
          { id: 1, number: "100", issuedAt: new Date("2024-06-01"), s3Key: "certs/old.png", replacedBy: { id: 2 } },
        ],
      }),
    ];
    renderWithRouter({ courses: courses as any });
    const [current, voided] = within(screen.getByRole("list", { name: "Certificates" })).getAllByRole("listitem");
    expect(current).toHaveTextContent("#101");
    expect(current).toHaveTextContent("Current");
    expect(within(current).getByRole("link")).toHaveAttribute("href", "https://assets.example.com/certs/new.png");
    expect(voided).toHaveTextContent("#100");
    expect(voided).toHaveTextContent("Voided");
    expect(within(voided).getByRole("link")).toHaveAttribute("href", "https://assets.example.com/certs/old.png");
  });

  it("does not render View Certificate link when no certificate", () => {
    renderWithRouter({
      courses: [makeCourse()] as any,
    });
    expect(screen.queryByText("View Certificate")).not.toBeInTheDocument();
  });
});
