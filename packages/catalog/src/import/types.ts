import type { DeviceCategory } from "@netstack/format";

/** The subset of a NetBox devicetype-library YAML file the importer reads. */
export interface NetBoxInterface {
  name: string;
  label?: string;
  type: string;
  mgmt_only?: boolean;
  poe_mode?: string;
  poe_type?: string;
  description?: string;
}

export interface NetBoxConsolePort {
  name: string;
  label?: string;
  type?: string;
  description?: string;
}

export interface NetBoxDevice {
  manufacturer: string;
  model: string;
  slug?: string;
  part_number?: string;
  u_height?: number;
  comments?: string;
  interfaces?: NetBoxInterface[];
  "console-ports"?: NetBoxConsolePort[];
  "module-bays"?: unknown[];
  "front-ports"?: unknown[];
  "rear-ports"?: unknown[];
}

export type RuleCapability = "managed" | "layer3" | "controller" | "wireless" | "nvr";

export interface VendorRule {
  /** Regular expression, tested against part number then model. First matching rule wins. */
  match: string;
  category: DeviceCategory;
  capabilities: RuleCapability[];
  tags: string[];
}

export interface VendorRules {
  vendors: Record<string, { domains: string[]; rules: VendorRule[] }>;
}

export interface NetBoxSource {
  /** Path inside the library, e.g. "device-types/MikroTik/CRS326-24G-2S-Plus-IN.yaml". */
  path: string;
  commit: string;
}

export interface ImportResult {
  draft: import("@netstack/format").DeviceType;
  /** Things the importer could not map cleanly. */
  warnings: string[];
  /** Warnings plus the check items still open: what a human or agent must verify. */
  toCheck: string[];
}
