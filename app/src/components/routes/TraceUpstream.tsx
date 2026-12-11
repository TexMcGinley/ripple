// Trace upstream (spec A2): a small tree from this industry back toward the
// shock. Each node lists its three largest suppliers by USD lost into it;
// clicking a supplier asks the scenario file for its own top three with one
// Cypher query, to any depth. The shocked industry is marked and ends a branch.
import { useEffect, useState, type JSX } from "react";
import type { CypherRun, UpstreamSupplier } from "@ripple/shared";
import { ROUTES_TEXT, upstreamNodeText } from "@ripple/shared";
import type { RippleClient } from "../../api/client";

interface Branch {
  loading: boolean;
  error: string | null;
  suppliers: UpstreamSupplier[];
}

export interface TraceUpstreamProps {
  client: RippleClient;
  scenarioId: string;
  rootId: string;
  /** Called with each query the tree runs, so the Cypher tab can show the last one. */
  onCypher(run: CypherRun): void;
}

const key = (path: string[]): string => path.join(">");

export function TraceUpstream({ client, scenarioId, rootId, onCypher }: TraceUpstreamProps): JSX.Element {
  const [branches, setBranches] = useState<Map<string, Branch>>(new Map());
  const [open, setOpen] = useState<Set<string>>(new Set([rootId]));

  const load = (path: string[]): void => {
    const k = key(path);
    const id = path[path.length - 1] ?? rootId;
    setBranches((m) => new Map(m).set(k, { loading: true, error: null, suppliers: [] }));
    client
      .getUpstream(scenarioId, id)
      .then((result) => {
        setBranches((m) => new Map(m).set(k, { loading: false, error: null, suppliers: result.suppliers }));
        onCypher(result.cypher);
      })
      .catch((cause: unknown) => {
        const error = cause instanceof Error ? cause.message : "Could not load the suppliers.";
        setBranches((m) => new Map(m).set(k, { loading: false, error, suppliers: [] }));
      });
  };

  // The root's suppliers load when the panel opens.
  useEffect(() => {
    setBranches(new Map());
    setOpen(new Set([rootId]));
    load([rootId]);
    // load closes over the client and ids listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, scenarioId, rootId]);

  const toggle = (path: string[]): void => {
    const k = key(path);
    setOpen((s) => {
      const next = new Set(s);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
    if (!branches.has(k)) load(path);
  };

  const renderBranch = (path: string[]): JSX.Element | null => {
    const branch = branches.get(key(path));
    if (!branch) return null;
    if (branch.loading) return <div className="trace-note">Loading…</div>;
    if (branch.error) return <div className="trace-note">{branch.error}</div>;
    if (branch.suppliers.length === 0) return <div className="trace-note">{ROUTES_TEXT.noSuppliers}</div>;
    return (
      <ul className="trace-list">
        {branch.suppliers.map((s) => {
          const childPath = [...path, s.id];
          const loop = path.includes(s.id);
          const canOpen = !s.shock && !loop;
          const isOpen = open.has(key(childPath));
          return (
            <li key={s.id}>
              <button
                type="button"
                className={s.shock ? "trace-node trace-shock" : "trace-node"}
                disabled={!canOpen}
                aria-expanded={canOpen ? isOpen : undefined}
                onClick={() => toggle(childPath)}
              >
                <span className="trace-caret" aria-hidden="true">
                  {canOpen ? (isOpen ? "▾" : "▸") : "·"}
                </span>
                <span className="trace-name">
                  {s.countryName} {s.name}
                </span>
                <span className="trace-value mono">{upstreamNodeText(s.usdLow, s.firstShortDay, s.shock)}</span>
                {loop ? <span className="trace-value">{ROUTES_TEXT.loop}</span> : null}
              </button>
              {canOpen && isOpen ? renderBranch(childPath) : null}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="trace">
      <p className="trace-note">{ROUTES_TEXT.traceHint}</p>
      {renderBranch([rootId])}
    </div>
  );
}
