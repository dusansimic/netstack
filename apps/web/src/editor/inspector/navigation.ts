import { editorStore, type SearchHit } from "@/store";

/** Selects one device and brings it into view. */
export function selectDevice(deviceId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [deviceId], linkIds: [], logicalLinkIds: [], groupIds: [] });
  state.focusEntities({ deviceIds: [deviceId] });
}

/** Selects one link and brings it into view. */
export function selectLink(linkId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [], linkIds: [linkId], logicalLinkIds: [], groupIds: [] });
  state.focusEntities({ linkIds: [linkId] });
}

/** Selects one logical link and brings its devices into view. */
export function selectLogicalLink(logicalLinkId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [], linkIds: [], logicalLinkIds: [logicalLinkId], groupIds: [] });
  state.focusEntities({ logicalLinkIds: [logicalLinkId] });
}

/** Selects one group and brings it into view. */
export function selectGroup(groupId: string) {
  const state = editorStore.getState();
  state.select({ deviceIds: [], linkIds: [], logicalLinkIds: [], groupIds: [groupId] });
  state.focusEntities({ groupIds: [groupId] });
}

/** Opens the Networks manager on a network. */
export function openNetwork(networkId: string) {
  editorStore.getState().openNetworks(networkId);
}

/**
 * What picking a search hit does: devices, cables and groups are selected and centered on the
 * canvas (switching back from the tables); networks, and addresses that are not assigned to a
 * device, open the Networks manager.
 */
export function activateHit(hit: SearchHit) {
  const canvas = () => editorStore.getState().setMainView("canvas");
  switch (hit.kind) {
    case "device":
      canvas();
      return selectDevice(hit.deviceId);
    case "address":
      if (hit.deviceId) {
        canvas();
        return selectDevice(hit.deviceId);
      }
      return openNetwork(hit.networkId);
    case "network":
      return openNetwork(hit.networkId);
    case "cable":
      canvas();
      return selectLink(hit.linkId);
    case "group":
      canvas();
      return selectGroup(hit.groupId);
  }
}
