import type { DeviceCategory } from "@netstack/format";
import {
  Box,
  Boxes,
  BrickWallFire,
  Cable,
  Cloud,
  Container,
  Cpu,
  Globe,
  HardDrive,
  Laptop,
  type LucideIcon,
  Monitor,
  Network,
  PanelTop,
  Plug,
  PlugZap,
  Printer,
  Radio,
  Router,
  Server,
  Smartphone,
  Video,
  Waypoints,
  Wifi,
  Zap,
} from "lucide-react";

const ICONS: Partial<Record<DeviceCategory, LucideIcon>> = {
  internet: Globe,
  "cloud-service": Cloud,
  modem: Cable,
  ont: Cable,
  "media-converter": Cable,
  "poe-injector": PlugZap,
  gateway: Router,
  router: Waypoints,
  firewall: BrickWallFire,
  "switch-l2": Network,
  "switch-l3": Network,
  "access-point": Wifi,
  "wireless-controller": Radio,
  server: Server,
  hypervisor: Boxes,
  nas: HardDrive,
  vm: Monitor,
  container: Container,
  pc: Monitor,
  laptop: Laptop,
  phone: Smartphone,
  printer: Printer,
  camera: Video,
  iot: Cpu,
  "patch-panel": PanelTop,
  ups: Zap,
  pdu: Plug,
  "power-source": Zap,
  ats: Plug,
};

export function categoryIcon(category: DeviceCategory): LucideIcon {
  return ICONS[category] ?? Box;
}

const LABELS: Partial<Record<DeviceCategory, string>> = {
  "switch-l2": "switch (L2)",
  "switch-l3": "switch (L3)",
  "access-point": "access point",
  "cloud-service": "cloud service",
  "patch-panel": "patch panel",
  "wireless-controller": "wireless controller",
  "media-converter": "media converter",
  "poe-injector": "PoE injector",
  "power-source": "power source",
  vm: "virtual machine",
};

export function categoryLabel(category: DeviceCategory): string {
  return LABELS[category] ?? category.replace(/^x-/, "");
}
