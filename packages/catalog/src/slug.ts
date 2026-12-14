/** Lowercase, non-alphanumerics to single dashes, no leading or trailing dash. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/\+/g, "-plus-")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Folder name of a vendor in `devices/` ("TP-Link" gives "tp-link"). */
export function vendorSlug(vendor: string): string {
  return slugify(vendor);
}
