import type { NetstackDocument } from "./generated/types";
import type { Problem } from "./problems";
import { buildContext, resolveLinks } from "./semantics/context";
import { ipamBoundsProblems, ipamConflictProblems } from "./semantics/ipam";
import { cableProblems, connectorProblems, poeProblems, speedProblems } from "./semantics/physical";
import { infoProblems, mgmtProblems, rackProblems } from "./semantics/placement";
import {
  cycles,
  duplicateIds,
  portGroupMembership,
  selfLinks,
  sharedPorts,
  unresolvedReferences,
} from "./semantics/structure";

export type { SemanticRule } from "./semantics/rules";
export { SEMANTIC_RULES } from "./semantics/rules";

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Semantic validation (SEM001..SEM201, see SEMANTIC_RULES) of a schema-valid document. Never throws on broken
 * references; those are reported as SEM002. Output order is deterministic (code, path, message).
 */
export function validateSemantics(doc: NetstackDocument): Problem[] {
  const ctx = buildContext(doc);
  const links = resolveLinks(ctx);
  const problems = [
    ...duplicateIds(ctx),
    ...unresolvedReferences(ctx),
    ...sharedPorts(ctx),
    ...cycles(ctx),
    ...portGroupMembership(ctx),
    ...selfLinks(ctx),
    ...connectorProblems(ctx, links),
    ...speedProblems(ctx, links),
    ...poeProblems(ctx, links),
    ...cableProblems(ctx, links),
    ...rackProblems(ctx),
    ...mgmtProblems(ctx),
    ...ipamBoundsProblems(ctx),
    ...ipamConflictProblems(ctx),
    ...infoProblems(ctx),
  ];
  return problems.sort(
    (a, b) => cmp(a.code, b.code) || cmp(a.path ?? "", b.path ?? "") || cmp(a.message, b.message),
  );
}
