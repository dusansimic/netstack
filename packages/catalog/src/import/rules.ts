import type { NetBoxDevice, VendorRule, VendorRules } from "./types";

export interface RuleMatch {
  rule: VendorRule;
  domains: string[];
}

/** First rule of the manufacturer whose regex matches the part number or the model. */
export function matchRule(device: NetBoxDevice, rules: VendorRules): RuleMatch | undefined {
  const vendor = rules.vendors[device.manufacturer];
  if (!vendor) return undefined;
  const candidates = [device.part_number, device.model].filter((s): s is string => !!s);
  for (const rule of vendor.rules) {
    const re = new RegExp(rule.match);
    if (candidates.some((c) => re.test(c))) return { rule, domains: vendor.domains };
  }
  return undefined;
}

/**
 * Product page from NetBox `comments`: the first https URL whose host is (a subdomain of) one of
 * the vendor domains. Returns undefined when there is none.
 */
export function sourceFromComments(
  comments: string | undefined,
  domains: readonly string[],
): string | undefined {
  if (!comments) return undefined;
  for (const m of comments.matchAll(/https:\/\/[^\s)\]>"']+/g)) {
    const url = m[0].replace(/[.,;]+$/, "");
    let host: string;
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (domains.some((d) => host === d || host.endsWith(`.${d}`))) return url;
  }
  return undefined;
}
