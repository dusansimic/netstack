import { parseDocument } from "@netstack/format";
import { describe, expect, it } from "vitest";
import { capErrors, fileNameFor, isAbortError, migrationMessage, openFailureFrom } from "./helpers";

describe("fileNameFor", () => {
  it("slugifies the document name", () => {
    expect(fileNameFor("My Home Lab!")).toBe("my-home-lab.netstack.json");
    expect(fileNameFor("Čačak  mreža")).toBe("cacak-mreza.netstack.json");
  });
  it("falls back for names without usable characters", () => {
    expect(fileNameFor("???")).toBe("network.netstack.json");
    expect(fileNameFor("")).toBe("network.netstack.json");
  });
  it("limits the length", () => {
    expect(fileNameFor("a".repeat(200)).length).toBeLessThan(80);
  });
});

describe("migrationMessage", () => {
  it("spans the whole chain", () => {
    expect(migrationMessage(["1.0.0 -> 1.1.0", "1.1.0 -> 1.2.0"])).toBe(
      "Upgraded from 1.0.0 to 1.2.0",
    );
  });
  it("is null without migrations", () => expect(migrationMessage([])).toBeNull());
});

describe("openFailureFrom", () => {
  it("reports JSON syntax errors", () => {
    const f = openFailureFrom("x.json", parseDocument("{nope"));
    expect(f.fileName).toBe("x.json");
    expect(f.parseError).toBeTruthy();
    expect(f.errors).toEqual([]);
  });
  it("lists schema errors with pointers", () => {
    const f = openFailureFrom("x.json", parseDocument(JSON.stringify({ formatVersion: 1 })));
    expect(f.parseError).toBeUndefined();
    expect(f.errors.length).toBeGreaterThan(0);
    expect(f.errors[0]).toEqual({ pointer: expect.any(String), message: expect.any(String) });
  });
});

describe("capErrors", () => {
  it("shows at most max and counts the rest", () => {
    expect(capErrors([1, 2, 3, 4], 3)).toEqual({ shown: [1, 2, 3], hidden: 1 });
    expect(capErrors([1], 3)).toEqual({ shown: [1], hidden: 0 });
  });
});

describe("isAbortError", () => {
  it("recognises AbortError", () => {
    expect(isAbortError(new DOMException("x", "AbortError"))).toBe(true);
    expect(isAbortError(new Error("x"))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});
