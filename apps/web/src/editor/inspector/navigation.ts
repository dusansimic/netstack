import { editorStore } from "@/store";

/** Selects one device and brings it into view. */
export function selectDevice(deviceId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [deviceId], linkIds: [], logicalLinkIds: [] });
  state.focusEntities({ deviceIds: [deviceId] });
}

/** Selects one link and brings it into view. */
export function selectLink(linkId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [], linkIds: [linkId], logicalLinkIds: [] });
  state.focusEntities({ linkIds: [linkId] });
}

/** Selects one logical link and brings its devices into view. */
export function selectLogicalLink(logicalLinkId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [], linkIds: [], logicalLinkIds: [logicalLinkId] });
  state.focusEntities({ logicalLinkIds: [logicalLinkId] });
}
