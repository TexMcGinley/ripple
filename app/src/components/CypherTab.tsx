import { useEffect, useState } from "react";
import type { CypherResult, CypherRun, ScenarioResults } from "@ripple/shared";
import type { RippleClient } from "../api/client";
import { cypherKind, formatCypherCell, formatCypherForDisplay, type CypherKind } from "../lib/cypher";
import { useAppActions } from "../store/app-store";
import { CYPHER_TEXT, relateServeCommand } from "@ripple/shared";

const DEFAULT_QUERY = `MATCH (n:Industry)
RETURN n.id AS id, n.name AS name
LIMIT 5`;

const DESCRIPTIONS: Record<CypherKind, string> = {
  upstream: CYPHER_TEXT.describeUpstream,
  routes: CYPHER_TEXT.describeRoutes,
  sample: CYPHER_TEXT.describeSample,
  own: CYPHER_TEXT.describeOwn,
};

export interface CypherTabProps {
  results: ScenarioResults;
  /** The last query the app ran for the open detail (paths or trace upstream), exactly as run. */
  cypher: CypherRun | null;
  client: RippleClient;
  /** Run the query when the tab opens (off in the guided tour, which waits for Run). */
  autoRun?: boolean;
  /** A query ran from Run, with its result (the tour names the first row). */
  onRan?(result: CypherResult): void;
}

export function CypherTab({ results, cypher, client, autoRun = true, onRan }: CypherTabProps) {
  const actions = useAppActions();
  const baseQuery = cypher?.query ?? DEFAULT_QUERY;
  const file = cypher?.file ?? results.scenario.file;
  const baseParams = cypher?.params ?? {};
  const paramsKey = JSON.stringify(baseParams);

  const [query, setQuery] = useState(baseQuery);
  const [editing, setEditing] = useState(false);
  const [result, setResult] = useState<CypherResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    let alive = true;
    setQuery(baseQuery);
    setEditing(false);
    setResult(null);
    setError(null);
    if (!autoRun) return undefined;
    setRunning(true);
    client
      .runCypher(results.scenario.id, baseQuery, baseParams)
      .then((next) => {
        if (alive) setResult(next);
      })
      .catch((cause: unknown) => {
        if (alive) setError(cause instanceof Error ? cause.message : "The query failed.");
      })
      .finally(() => {
        if (alive) setRunning(false);
      });
    return () => {
      alive = false;
    };
    // baseParams is covered by paramsKey.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseQuery, paramsKey, results.scenario.id, client, autoRun]);

  async function copyQuery() {
    try {
      await navigator.clipboard.writeText(query);
      actions.showNotice("Query copied.");
    } catch {
      actions.showNotice("Copy is not available in this browser.");
    }
  }

  async function runQuery() {
    setRunning(true);
    setError(null);
    try {
      const next = await client.runCypher(results.scenario.id, query, query === baseQuery ? baseParams : undefined);
      setResult(next);
      setEditing(false);
      onRan?.(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The query failed.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="cypher">
      <div className="cypher-left">
        <div className="cypher-head">
          <span>
            Query run on <span className="mono">{file}</span>
          </span>
          <span className="code-actions">
            <button type="button" className="action-button" onClick={copyQuery}>
              Copy
            </button>
            {editing ? null : (
              <button type="button" className="action-button" onClick={() => setEditing(true)}>
                Edit and run
              </button>
            )}
            {editing ? null : (
              <button type="button" className="action-button primary" onClick={runQuery} disabled={running} data-tour="cypher-run">
                {running ? CYPHER_TEXT.running : CYPHER_TEXT.run}
              </button>
            )}
          </span>
        </div>

        {/* One plain line on what the query asks, always shown (run B3, F5). */}
        <p className="cypher-describe" data-testid="cypher-describe">
          {DESCRIPTIONS[cypherKind(query, cypher?.query ?? null, DEFAULT_QUERY)]}
        </p>

        {editing ? (
          <>
            <textarea
              className="code-area"
              aria-label="Cypher query"
              value={query}
              spellCheck={false}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="code-actions">
              <button type="button" className="action-button" onClick={() => setEditing(false)}>
                Cancel
              </button>
              <button type="button" className="action-button primary" onClick={runQuery} disabled={running}>
                {running ? "Running…" : "Run"}
              </button>
            </div>
          </>
        ) : (
          <pre className="code-block">{formatCypherForDisplay(query)}</pre>
        )}

        {Object.keys(baseParams).length > 0 && query === baseQuery ? (
          <div className="stat-note mono">
            Parameters:{" "}
            {Object.entries(baseParams)
              .map(([key, value]) => `${key} = ${JSON.stringify(value)}`)
              .join(", ")}
          </div>
        ) : null}
      </div>

      <div className="cypher-right">
        <div className="cypher-result-title">
          Result · {result ? `${result.rows.length} rows · ${result.ms} ms` : running ? "running" : autoRun ? "no rows" : CYPHER_TEXT.notRun}
        </div>

        {result?.error ? <div className="cypher-error">{result.error}</div> : null}
        {error ? <div className="cypher-error">{error}</div> : null}

        {result && !result.error && result.rows.length > 0 ? (
          <table className="cypher-table">
            <thead>
              <tr>
                {result.columns.map((column) => (
                  <th key={column}>{column}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {result.rows.map((row, index) => (
                <tr key={index}>
                  {result.columns.map((column) => {
                    const cell = formatCypherCell(row[column]);
                    return (
                      <td key={column} title={cell.title !== cell.text ? cell.title : undefined}>
                        {cell.text}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}

        <div className="serve-box">
          <p>{CYPHER_TEXT.serveLead}</p>
          <div className="serve-command" data-testid="serve-command">
            {relateServeCommand(results.scenario.path)}
          </div>
          <p className="stat-note" style={{ marginTop: 8 }}>
            {CYPHER_TEXT.serveThen}
          </p>
        </div>
      </div>
    </div>
  );
}