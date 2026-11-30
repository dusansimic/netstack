import { editorStore } from "@/store";

/** Selects one device and brings it into view. */
export function selectDevice(deviceId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [deviceId], linkIds: [] });
  state.focusEntities({ deviceIds: [deviceId] });
}

/** Selects one link and brings it into view. */
export function selectLink(linkId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [], linkIds: [linkId] });
  state.focusEntities({ linkIds: [linkId] });
}
