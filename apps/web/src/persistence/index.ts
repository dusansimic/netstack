import { editorStore } from "@/store";
import { attachPersistence } from "./session";

/** The app-wide persistence session for the editor store (autosave, dirty tracking, restore). */
export const persistence = attachPersistence(editorStore);

export * from "./file-state";
export * from "./helpers";
export { shouldWarnOnUnload } from "./session";
export * from "./working-copy";
