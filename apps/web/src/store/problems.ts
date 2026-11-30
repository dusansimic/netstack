import {
  type NetstackDocument,
  type Problem,
  type ProblemSeverity,
  SEMANTIC_RULES,
  type SemanticRule,
  validateSemantics,
} from "@netstack/format";
import type { Selection } from "./editor-store";

export const SEVERITIES: readonly ProblemSeverity[] = ["error", "warning", "info"];

export interface ProblemGroup {
  severity: ProblemSeverity;
  problems: Problem[];
}

/** Non-empty groups in severity order (errors first); order within a group is preserved. */
export function groupProblems(problems: readonly Problem[]): ProblemGroup[] {
  return SEVERITIES.map((severity) => ({
    severity,
    problems: problems.filter((p) => p.severity === severity),
  })).filter((g) => g.problems.length > 0);
}

export type ProblemStatus = "valid" | "warning" | "error";
export interface ProblemSummary {
  errors: number;
  warnings: number;
  infos: number;
  /** Infos never make a document "not valid". */
  status: ProblemStatus;
}

export function summarizeProblems(problems: readonly Problem[]): ProblemSummary {
  let errors = 0;
  let warnings = 0;
  let infos = 0;
  for (const p of problems) {
    if (p.severity === "error") errors++;
    else if (p.severity === "warning") warnings++;
    else infos++;
  }
  return {
    errors,
    warnings,
    infos,
    status: errors > 0 ? "error" : warnings > 0 ? "warning" : "valid",
  };
}

const RULES = new Map<string, SemanticRule>(SEMANTIC_RULES.map((r) => [r.code, r]));
export const ruleFor = (code: string): SemanticRule | undefined => RULES.get(code);

/** The devices and links (physical and logical) a problem refers to; other ids (ports...) are ignored. */
export function selectionForProblem(
  doc: Pick<NetstackDocument, "devices" | "links" | "logicalLinks" | "groups">,
  problem: Pick<Problem, "entityIds">,
): Selection {
  const devices = new Set(doc.devices.map((d) => d.id));
  const links = new Set(doc.links.map((l) => l.id));
  const logical = new Set(doc.logicalLinks.map((l) => l.id));
  const groups = new Set(doc.groups.map((g) => g.id));
  const groupIds: string[] = [];
  const deviceIds: string[] = [];
  const linkIds: string[] = [];
  const logicalLinkIds: string[] = [];
  for (const id of new Set(problem.entityIds)) {
    if (devices.has(id)) deviceIds.push(id);
    else if (links.has(id)) linkIds.push(id);
    else if (logical.has(id)) logicalLinkIds.push(id);
    else if (groups.has(id)) groupIds.push(id);
  }
  return { deviceIds, linkIds, logicalLinkIds, groupIds };
}

/**
 * The network a problem is about, for problems that select no canvas entity: the first entity id
 * that is a network, else the network its JSON pointer (`/networks/<i>/...`) points into.
 */
export function networkIdForProblem(
  doc: Pick<NetstackDocument, "networks">,
  problem: Pick<Problem, "entityIds" | "path">,
): string | undefined {
  const byId = problem.entityIds.find((id) => doc.networks.some((n) => n.id === id));
  if (byId) return byId;
  const m = problem.path?.match(/^\/networks\/(\d+)(?:\/|$)/);
  return m ? doc.networks[Number(m[1])]?.id : undefined;
}

/** Did anything change that semantic validation looks at (not just viewport / timestamps)? */
export function validationInputsChanged(a: NetstackDocument, b: NetstackDocument): boolean {
  if (a === b) return false;
  if (
    a.devices !== b.devices ||
    a.links !== b.links ||
    a.logicalLinks !== b.logicalLinks ||
    a.groups !== b.groups ||
    a.networks !== b.networks ||
    a.views.length !== b.views.length
  )
    return true;
  return a.views.some((v, i) => {
    const w = b.views[i];
    return !w || v.id !== w.id || v.nodes !== w.nodes || v.edges !== w.edges;
  });
}

interface ProblemsHost {
  getState: () => { doc: NetstackDocument; setProblems: (problems: Problem[]) => void };
  subscribe: (
    listener: (
      state: { doc: NetstackDocument; setProblems: (problems: Problem[]) => void },
      prev: { doc: NetstackDocument },
    ) => void,
  ) => () => void;
}

/**
 * Keeps `ui.problems` up to date: validates immediately now (document just loaded) and after a
 * debounce whenever the document changes in a way validation can see. Returns a disposer.
 */
export function attachProblemsRunner(store: ProblemsHost, debounceMs = 300): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    timer = undefined;
    const { doc, setProblems } = store.getState();
    setProblems(validateSemantics(doc));
  };
  run();
  const unsubscribe = store.subscribe((state, prev) => {
    if (state.doc === prev.doc) return;
    if (state.doc.document.id !== prev.doc.document.id) {
      // A different document was loaded: no stale problems, no delay.
      if (timer) clearTimeout(timer);
      run();
      return;
    }
    if (!validationInputsChanged(prev.doc, state.doc)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, debounceMs);
  });
  return () => {
    if (timer) clearTimeout(timer);
    unsubscribe();
  };
}
