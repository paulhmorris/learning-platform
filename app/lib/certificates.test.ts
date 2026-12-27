import { describe, expect, it } from "vitest";

import { voidReasonSchema } from "./certificates";

describe("voidReasonSchema", () => {
  it.each([
    [{ voidReasonCode: "01" }, true],
    [{ voidReasonCode: "" }, false],
    [{ voidReasonCode: "02" }, false],
    [{ voidReasonCode: "12" }, false],
    [{ voidReasonCode: "12", voidReasonDescription: "Wrong county" }, true],
  ])("%o is valid: %s", (value, valid) => {
    expect(voidReasonSchema.safeParse(value).success).toBe(valid);
  });
});
