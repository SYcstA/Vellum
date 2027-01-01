/* Test only: runs the app's own SQL on a real in-memory SQLite (built into Node). */
declare const process: { getBuiltinModule(id: "node:sqlite"): { DatabaseSync: new (path: string) => any } };

let raw: any;
let failOn: RegExp | null = null;
let held: { pattern: RegExp; until: Promise<void> } | null = null;
let readDone: (() => void) | null = null;
export function freshSqlite(): void {
  raw = new (process.getBuiltinModule("node:sqlite").DatabaseSync)(":memory:");
  raw.exec("PRAGMA foreign_keys = ON");
  failOn = null;
  held = null;
  readDone = null;
}
export const exec = (sql: string): void => raw.exec(sql);
export const all = (sql: string): any[] => raw.prepare(sql).all().map((r: object) => ({ ...r }));
/** Statements matching this throw; null turns it off. */
export const failWhen = (pattern: RegExp | null): void => { failOn = pattern; };

/** Statements matching this wait, as while another program holds the database. */
export const holdWhen = (pattern: RegExp, until: Promise<void>): void => { held = { pattern, until }; };
/** Runs once, right after the next read. */
export const afterNextRead = (fn: () => void): void => { readDone = fn; };

/** Stand-in for the command in src-tauri/src/database.rs, which the page calls through `invoke`. */
export const runTransaction = async ({ statements }: { statements: [string, unknown[]][] }): Promise<void> => {
  if (statements.some(([sql]) => held?.pattern.test(sql))) await held!.until;
  raw.exec("BEGIN");
  try {
    for (const [sql, values] of statements) {
      if (failOn?.test(sql)) throw new Error("disk full");
      raw.prepare(sql).run(...values);
    }
    raw.exec("COMMIT");
  } catch (err) {
    raw.exec("ROLLBACK");
    throw err;
  }
};
/** Stand-in for @tauri-apps/api/core. */
export const tauriCore = {
  invoke: async (cmd: string, args: any) => (cmd === "run_transaction" ? runTransaction(args) : null),
  convertFileSrc: (path: string) => path,
};

/** Stand-in for @tauri-apps/plugin-sql. */
export const pluginSql = {
  default: {
    load: async () => ({
      execute: async (sql: string, params: unknown[] = []) => {
        if (held?.pattern.test(sql)) await held.until;
        if (failOn?.test(sql)) throw new Error("disk full");
        const r = raw.prepare(sql).run(...params);
        return { rowsAffected: Number(r.changes), lastInsertId: Number(r.lastInsertRowid) };
      },
      select: async (sql: string, params: unknown[] = []) => {
        if (failOn?.test(sql)) throw new Error("disk full");
        const rows = raw.prepare(sql).all(...params).map((r: object) => ({ ...r }));
        const done = readDone;
        readDone = null;
        done?.();
        return rows;
      },
    }),
  },
};
