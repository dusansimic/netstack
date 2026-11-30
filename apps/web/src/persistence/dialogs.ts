import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import type { OpenFailure } from "./helpers";

export interface ConfirmRequest {
  title: string;
  description: string;
  confirmLabel: string;
  resolve: (confirmed: boolean) => void;
}

interface DialogState {
  openFailure: OpenFailure | null;
  confirm: ConfirmRequest | null;
}

/** State of the global file dialogs (rendered once by `<FileDialogs />`). */
export const dialogStore = createStore<DialogState>()(() => ({ openFailure: null, confirm: null }));

export function showOpenFailure(failure: OpenFailure) {
  dialogStore.setState({ openFailure: failure });
}

/** Asks the user to confirm; resolves false when dismissed. */
export function askConfirm(request: Omit<ConfirmRequest, "resolve">): Promise<boolean> {
  return new Promise((resolve) => {
    dialogStore.getState().confirm?.resolve(false);
    dialogStore.setState({ confirm: { ...request, resolve } });
  });
}

export function useDialogs<T>(selector: (s: DialogState) => T): T {
  return useStore(dialogStore, selector);
}
