import { registerTemplates } from "@netstack/catalog";
import type { DeviceType } from "@netstack/format";
import { create } from "zustand";

export type BrandedStatus = "idle" | "loading" | "ready" | "error";

export interface BrandedState {
  status: BrandedStatus;
  /** Branded templates; empty until `status` is "ready". */
  templates: readonly DeviceType[];
  /** Loads the branded catalog chunk once; call again after an error to retry. */
  load: () => Promise<void>;
}

type Importer = () => Promise<{ brandedTemplates: readonly DeviceType[] }>;

/**
 * Store of the lazily loaded branded catalog. Lives outside the document and the undo history.
 * Loading registers the templates so `getTemplate` and friends find them.
 */
export function createBrandedStore(importer: Importer) {
  return create<BrandedState>((set, get) => ({
    status: "idle",
    templates: [],
    load: async () => {
      const { status } = get();
      if (status === "loading" || status === "ready") return;
      set({ status: "loading" });
      try {
        const { brandedTemplates } = await importer();
        registerTemplates(brandedTemplates);
        set({ status: "ready", templates: brandedTemplates });
      } catch {
        set({ status: "error" });
      }
    },
  }));
}

/** Own chunk: the data must stay out of the entry bundle (see scripts/check-bundle.mjs). */
export const useBrandedCatalog = createBrandedStore(() => import("@netstack/catalog/branded"));

/** Starts loading when the browser is idle. Returns a cancel function. */
export function loadBrandedWhenIdle(): () => void {
  const load = () => void useBrandedCatalog.getState().load();
  if (typeof requestIdleCallback === "function") {
    const handle = requestIdleCallback(load);
    return () => cancelIdleCallback(handle);
  }
  const handle = setTimeout(load, 200);
  return () => clearTimeout(handle);
}
