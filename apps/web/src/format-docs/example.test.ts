import { serializeDocument, validateSchema } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { MINIMAL_EXAMPLE } from "./example";

describe("minimal example", () => {
  it("passes schema validation", () => {
    const res = validateSchema(JSON.parse(serializeDocument(MINIMAL_EXAMPLE)));
    expect(res.ok, JSON.stringify(res)).toBe(true);
  });
});
