// Small storage ports. The importer, publisher, queue writer and unlock job talk to
// storage only through these, so the same code runs against local D1 and R2 in workerd
// (tests, Worker) and against the `cf` CLI (scripts).

/** A value bound to a SQL parameter. Never written into SQL text. */
export type SqlValue = string | number | null;

export interface SqlStatement {
  sql: string;
  params: SqlValue[];
}

export type SqlRow = Record<string, unknown>;

export interface SqlPort {
  /** Runs one statement that returns no rows. Failures propagate. */
  run(sql: string, params?: SqlValue[]): Promise<void>;
  /** Runs one query and returns its rows. Failures propagate. */
  all(sql: string, params?: SqlValue[]): Promise<SqlRow[]>;
  /** Runs the statements in order as one transaction. Failures propagate and nothing is kept. */
  batch(statements: SqlStatement[]): Promise<void>;
}

export interface ObjectPort {
  /** Stores the bytes unchanged under the key. */
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** The object's size, or `null` when there is no such object. */
  head(key: string): Promise<{ size: number } | null>;
  /** The object's bytes, or `null` when there is no such object. */
  get(key: string): Promise<Uint8Array | null>;
}

/** Where the publisher reads file bytes from. `null` means the file could not be read. */
export interface BlobSource {
  readFile(path: string): Promise<Uint8Array | null>;
}
