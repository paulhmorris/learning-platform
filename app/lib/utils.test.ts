import type { Attribute } from "@strapi/types";

import {
  formatSeconds,
  getLessonsInOrder,
  getLockedLessonIds,
  getPreviewValues,
  getStrapiImgSrcSetAndSizes,
  hexToPartialHSL,
  normalizeSeconds,
  valueIsNotNullishOrZero,
} from "~/lib/utils";

describe("getStrapiImgSrcSetAndSizes", () => {
  it("returns empty strings when formats is undefined", () => {
    expect(getStrapiImgSrcSetAndSizes(undefined)).toEqual({ srcSet: "", sizes: "" });
  });

  it("builds srcSet and sizes from formats object", () => {
    const formats = {
      small: { url: "/small.jpg", width: 320 },
      large: { url: "/large.jpg", width: 1024 },
    } as unknown as Attribute.JsonValue;

    const result = getStrapiImgSrcSetAndSizes(formats);
    expect(result.srcSet).toContain("/small.jpg 320w");
    expect(result.srcSet).toContain("/large.jpg 1024w");
    expect(result.sizes).toContain("(max-width: 320px) 320px");
    expect(result.sizes).toContain("(max-width: 1024px) 1024px");
  });
});

describe("valueIsNotNullishOrZero", () => {
  it("returns false for null or 0", () => {
    expect(valueIsNotNullishOrZero(null)).toBe(false);
    expect(valueIsNotNullishOrZero(0)).toBe(false);
  });
  it("returns true for other values", () => {
    expect(valueIsNotNullishOrZero(1)).toBe(true);
    expect(valueIsNotNullishOrZero("")).toBe(true);
    expect(valueIsNotNullishOrZero(undefined as any)).toBe(false);
  });
});

describe("formatSeconds", () => {
  it("formats seconds as m:ss", () => {
    expect(formatSeconds(75)).toBe("1:15");
    expect(formatSeconds(5)).toBe("0:05");
    expect(formatSeconds(0)).toBe("0:00");
  });
});

describe("normalizeSeconds", () => {
  it("renders minutes under or equal to 1 hour", () => {
    expect(normalizeSeconds(90)).toBe("1 min");
    expect(normalizeSeconds(3600)).toBe("60 min");
  });
  it("renders hours and minutes over 1 hour with pluralization", () => {
    expect(normalizeSeconds(3601)).toBe("1 hr 0 min");
    expect(normalizeSeconds(7200)).toBe("2 hrs 0 min");
    expect(normalizeSeconds(7265)).toBe("2 hrs 1 min");
  });
});

describe("hexToPartialHSL", () => {
  it("returns null for falsy input", () => {
    expect(hexToPartialHSL(undefined)).toBeNull();
  });
  it("handles 3-digit hex", () => {
    expect(hexToPartialHSL("#fff")).toBe("0 0% 100%");
    expect(hexToPartialHSL("#000")).toBe("0 0% 0%");
  });
  it("handles 6-digit hex", () => {
    expect(hexToPartialHSL("#ff0000")).toBe("0 100% 50%");
    expect(hexToPartialHSL("#00ff00")).toBe("120 100% 50%");
    expect(hexToPartialHSL("#0000ff")).toBe("240 100% 50%");
  });
});

/** Section 1: lessons 1, 2 + quiz 100. Section 2: lessons 3, 4 + quiz 200. Section 3: lesson 5. */
function makeCourse({ freePreview = [] as Array<number>, extraSections = [] as Array<unknown> } = {}) {
  const lesson = (id: number) => ({
    id,
    attributes: {
      title: `Lesson ${id}`,
      slug: `lesson-${id}`,
      uuid: `uuid-${id}`,
      has_video: false,
      allows_free_preview: freePreview.includes(id),
    },
  });
  return {
    id: 1,
    attributes: {
      sections: [
        { id: 1, title: "S1", lessons: { data: [lesson(1), lesson(2)] }, quiz: { data: { id: 100, attributes: {} } } },
        { id: 2, title: "S2", lessons: { data: [lesson(3), lesson(4)] }, quiz: { data: { id: 200, attributes: {} } } },
        { id: 3, title: "S3", lessons: { data: [lesson(5)] } },
        ...extraSections.map((lessons, idx) => ({ id: 10 + idx, title: "Extra", lessons: { data: lessons } })),
      ],
    },
  } as unknown as Parameters<typeof getLockedLessonIds>[0]["course"];
}

function makeState({ completed = [] as Array<number>, passedQuizzes = [] as Array<number>, course = makeCourse() }) {
  const lessonProgress = completed.map((lessonId) => ({ lessonId, isCompleted: true, durationInSeconds: null }));
  return {
    course,
    lessonProgress,
    lessons: getLessonsInOrder({ course, progress: lessonProgress }),
    quizProgress: passedQuizzes.map((quizId) => ({ quizId, isCompleted: true })),
  };
}

describe("getLockedLessonIds", () => {
  function locked({ hasAccess = true, ...args }: Parameters<typeof makeState>[0] & { hasAccess?: boolean }) {
    return [...getLockedLessonIds({ ...makeState(args), hasAccess })].toSorted();
  }

  it("only opens the first lesson for a new buyer", () => {
    expect(locked({})).toEqual([2, 3, 4, 5]);
  });

  it("opens the next lesson after completing the previous one", () => {
    expect(locked({ completed: [1] })).toEqual([3, 4, 5]);
  });

  it("keeps the next section locked until the previous section quiz is passed", () => {
    expect(locked({ completed: [1, 2] })).toEqual([3, 4, 5]);
    expect(locked({ completed: [1, 2], passedQuizzes: [100] })).toEqual([4, 5]);
  });

  it("blocks on any earlier unpassed quiz, not just the previous section's", () => {
    expect(locked({ completed: [1, 2, 3, 4], passedQuizzes: [200] })).toEqual([5]);
    expect(locked({ completed: [1, 2, 3, 4], passedQuizzes: [100, 200] })).toEqual([]);
  });

  it("locks everything without access except free preview lessons", () => {
    expect(locked({ hasAccess: false })).toEqual([1, 2, 3, 4, 5]);
    expect(locked({ hasAccess: false, completed: [1], course: makeCourse({ freePreview: [4] }) })).toEqual([
      1, 2, 3, 5,
    ]);
  });

  it("always opens free preview lessons, even out of order", () => {
    expect(locked({ course: makeCourse({ freePreview: [4] }) })).toEqual([2, 3, 5]);
  });

  it("does not let a completed free preview lesson skip earlier lessons", () => {
    expect(locked({ completed: [3], course: makeCourse({ freePreview: [3] }) })).toEqual([2, 4, 5]);
  });

  it("keeps completed lessons open for buyers even if an earlier one is incomplete", () => {
    expect(locked({ completed: [1, 4] })).toEqual([3, 5]);
  });

  it("judges a lesson reused in a later section by its first position", () => {
    const course = makeCourse({ extraSections: [[{ id: 2, attributes: { slug: "lesson-2", uuid: "uuid-2" } }]] });
    expect(locked({ completed: [1], course })).toEqual([3, 4, 5]);
  });
});

describe("getPreviewValues nextQuiz", () => {
  it("points at the earliest unpassed quiz before any incomplete lesson", () => {
    const state = makeState({ completed: [1, 2, 3, 4], passedQuizzes: [200] });
    expect(getPreviewValues(state).nextQuiz?.id).toBe(100);
  });

  it("is null while the current section has incomplete lessons", () => {
    expect(getPreviewValues(makeState({ completed: [1] })).nextQuiz).toBeNull();
  });
});
