import { type NetstackDocument, serializeDocument } from "@netstack/format";
import { getNodesBounds, type Node, type Rect } from "@xyflow/react";
import { toPng, toSvg } from "html-to-image";

export const EXPORT_PADDING = 40;
export const EXPORT_MAX_SIDE = 8192;
const PIXEL_RATIO = 2;

export function slugify(name: string, fallback = "netstack"): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || fallback;
}

export interface ExportGeometry {
  width: number;
  height: number;
  /** Viewport transform that maps the node bounds into the image. */
  viewport: { x: number; y: number; zoom: number };
  /** Scale factor applied to the bitmap (2 when under the clamp, otherwise 1). */
  pixelRatio: number;
}

/**
 * Image size at zoom 1 plus padding, scaled down uniformly so neither side
 * (including the pixel ratio) exceeds `maxSide`.
 */
export function computeExportGeometry(
  bounds: Rect,
  padding = EXPORT_PADDING,
  maxSide = EXPORT_MAX_SIDE,
): ExportGeometry {
  const fullW = Math.max(1, bounds.width + padding * 2);
  const fullH = Math.max(1, bounds.height + padding * 2);
  const zoom = Math.min(1, maxSide / Math.max(fullW, fullH));
  const width = Math.max(1, Math.round(fullW * zoom));
  const height = Math.max(1, Math.round(fullH * zoom));
  const pixelRatio = Math.max(width, height) * PIXEL_RATIO <= maxSide ? PIXEL_RATIO : 1;
  return {
    width,
    height,
    viewport: {
      x: (padding - bounds.x) * zoom,
      y: (padding - bounds.y) * zoom,
      zoom,
    },
    pixelRatio,
  };
}

const EXCLUDED_CLASSES = [
  "react-flow__minimap",
  "react-flow__controls",
  "react-flow__attribution",
  "react-flow__panel",
  "react-flow__selection",
  "react-flow__nodesselection",
  "react-flow__handle-tooltip",
  // The logical-connection dot is an editing aid, not part of the diagram.
  "ns-logical-handle",
];

export function shouldIncludeNode(node: unknown): boolean {
  const el = node as { classList?: DOMTokenList };
  if (!el.classList) return true;
  return !EXCLUDED_CLASSES.some((c) => el.classList?.contains(c));
}

function canvasBackground(): string {
  for (const el of [document.querySelector(".react-flow"), document.body]) {
    if (!el) continue;
    const color = getComputedStyle(el).backgroundColor;
    if (color && color !== "transparent" && color !== "rgba(0, 0, 0, 0)") return color;
  }
  return "#ffffff";
}

export function download(href: string, filename: string): void {
  const a = document.createElement("a");
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    download(url, filename);
  } finally {
    // Revoke after the browser has started the download.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export type ImageFormat = "png" | "svg";

export async function exportImage(
  format: ImageFormat,
  nodes: Node[],
  documentName: string,
): Promise<void> {
  if (nodes.length === 0) throw new Error("Nothing to export");
  const viewportEl = document.querySelector<HTMLElement>(".react-flow__viewport");
  if (!viewportEl) throw new Error("Canvas is not ready");

  const geometry = computeExportGeometry(getNodesBounds(nodes));
  const { width, height, viewport } = geometry;
  const options = {
    backgroundColor: canvasBackground(),
    width,
    height,
    filter: shouldIncludeNode,
    style: {
      width: `${width}px`,
      height: `${height}px`,
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.zoom})`,
    },
  };
  const dataUrl =
    format === "png"
      ? await toPng(viewportEl, { ...options, pixelRatio: geometry.pixelRatio })
      : await toSvg(viewportEl, options);
  download(dataUrl, `${slugify(documentName)}.${format}`);
}

export function exportJson(doc: NetstackDocument): void {
  const blob = new Blob([serializeDocument(doc)], { type: "application/json" });
  downloadBlob(blob, `${slugify(doc.document.name)}.netstack.json`);
}
