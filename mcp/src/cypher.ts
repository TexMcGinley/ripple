// Read-only Cypher for agents. The server also plans every query with EXPLAIN
// and refuses anything that is not a read (and opens preset files read-only);
// this check answers first with one clear message.

/** Write clauses and procedure calls (CALL can reach write procedures). */
const WRITE = /\b(CREATE|MERGE|SET|DELETE|DETACH|REMOVE|DROP|LOAD|FOREACH|CALL)\b/i;

/** Comments do not count as writes; strings are left in, as the server reads them. */
function withoutComments(query: string): string {
  return query.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/\/\/[^\n]*/g, " ");
}

export function isWriteQuery(query: string): boolean {
  return WRITE.test(withoutComments(query));
}

/** The server's own refusals of a write (keyword check or query plan). */
export function isServerWriteRefusal(message: string): boolean {
  return /only read queries are allowed/i.test(message);
}

export const MAX_ROWS = 100;
