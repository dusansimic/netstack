import { getTemplate } from "@netstack/catalog";
import { brandedTemplates } from "@netstack/catalog/branded";
import { describe, expect, it, vi } from "vitest";
import { createBrandedStore } from "./branded-store";

describe("branded store", () => {
  it("starts idle with no templates", () => {
    const store = createBrandedStore(async () => ({ brandedTemplates }));
    expect(store.getState().status).toBe("idle");
    expect(store.getState().templates).toEqual([]);
  });

  it("loads once, registers the templates and becomes ready", async () => {
    const importer = vi.fn(async () => ({ brandedTemplates }));
    const store = createBrandedStore(importer);
    const first = store.getState().load();
    expect(store.getState().status).toBe("loading");
    await first;
    await store.getState().load();
    expect(importer).toHaveBeenCalledTimes(1);
    expect(store.getState().status).toBe("ready");
    expect(store.getState().templates.length).toBe(brandedTemplates.length);
    const id = brandedTemplates[0]?.catalogId ?? "";
    expect(getTemplate(id)?.catalogId).toBe(id);
  });

  it("does not start a second import while loading", async () => {
    const importer = vi.fn(async () => ({ brandedTemplates }));
    const store = createBrandedStore(importer);
    await Promise.all([store.getState().load(), store.getState().load()]);
    expect(importer).toHaveBeenCalledTimes(1);
  });

  it("reports an error and retries on the next load", async () => {
    const importer = vi
      .fn<() => Promise<{ brandedTemplates: typeof brandedTemplates }>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue({ brandedTemplates });
    const store = createBrandedStore(importer);
    await store.getState().load();
    expect(store.getState().status).toBe("error");
    await store.getState().load();
    expect(store.getState().status).toBe("ready");
    expect(importer).toHaveBeenCalledTimes(2);
  });
});
