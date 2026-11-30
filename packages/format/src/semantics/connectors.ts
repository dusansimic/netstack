import type { CableMedium, Port } from "../generated/types";

/** Physical interface kind of one end of a link, after taking the transceiver module into account. */
export type EndKind =
  | "rj45"
  | "cage" // empty or unknown-module SFP/QSFP cage
  | "cage-copper" // cage with a copper (RJ45) module
  | "cage-fiber" // cage with a fiber module
  | "cage-attached" // cage with a DAC/AOC (cable-attached) module
  | "fiber-jack"
  | "console"
  | "coax"
  | "wireless"
  | "virtual"
  | "none"
  | "unknown"; // custom x-* connector: never checked

const CAGES: ReadonlySet<string> = new Set([
  "sfp",
  "sfp+",
  "sfp28",
  "sfp56",
  "qsfp+",
  "qsfp28",
  "qsfp56",
  "qsfp-dd",
]);
const FIBER_JACKS: ReadonlySet<string> = new Set(["lc", "sc", "st"]);
const CONSOLE: ReadonlySet<string> = new Set(["rj45-console", "usb-a", "usb-c"]);

/**
 * Effective kind of a port. A transceiver `module` only matters for cage connectors; its medium
 * decides what the cage behaves like (copper -> RJ45-like, fiber -> fiber, dac/aoc -> cable attached).
 */
export function endKind(port: Pick<Port, "connector" | "module">): EndKind {
  const c = port.connector;
  if (CAGES.has(c)) {
    switch (port.module?.medium) {
      case "copper":
        return "cage-copper";
      case "fiber":
        return "cage-fiber";
      case "dac":
        return "cage-attached";
      default:
        return "cage";
    }
  }
  if (c === "rj45") return "rj45";
  if (FIBER_JACKS.has(c)) return "fiber-jack";
  if (CONSOLE.has(c)) return "console";
  if (c === "coax-f") return "coax";
  if (c === "wireless" || c === "virtual" || c === "none") return c;
  return "unknown";
}

const isAttached = (m: CableMedium | undefined) => m === "dac" || m === "aoc";

/**
 * Can two ends be joined by a cable of `cable` medium? Wireless is never joinable (reported
 * separately) and custom connectors are never judged.
 */
export function endsCompatible(a: EndKind, b: EndKind, cable: CableMedium | undefined): boolean {
  if (a === "unknown" || b === "unknown") return true;
  if (a === "wireless" || b === "wireless") return false;
  if (a === "none" || b === "none") return false;
  const pair = (x: EndKind, y: EndKind) => (a === x && b === y) || (a === y && b === x);
  const both = (x: EndKind) => a === x && b === x;

  if (a === "console" || b === "console") {
    const other = a === "console" ? b : a;
    return (other === "console" || other === "rj45") && cable === "console";
  }
  if (both("rj45") || pair("rj45", "cage-copper")) return true;
  if (a.startsWith("cage") && b.startsWith("cage")) {
    if (isAttached(cable)) return true;
    return (
      both("cage-fiber") || both("cage-copper") || both("cage-attached") // attached modules carry their own cable
    );
  }
  if (pair("cage-fiber", "fiber-jack") || both("fiber-jack")) return true;
  return both("coax") || both("virtual");
}

/** Convenience wrapper over `endKind` + `endsCompatible`. */
export function connectorsCompatible(
  a: Pick<Port, "connector" | "module">,
  b: Pick<Port, "connector" | "module">,
  cable?: CableMedium,
): boolean {
  return endsCompatible(endKind(a), endKind(b), cable);
}
