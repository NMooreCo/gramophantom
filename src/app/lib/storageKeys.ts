// The storage shape and the old single-Project keys, shared by store.ts and shelfStore.ts
// so that neither imports the other. No behaviour lives here.

/** The slice of the Storage interface the stores use, so tests can fake it. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Optional key listing, used only to rebuild an unreadable Shelf_Index. */
  readonly length?: number;
  key?(index: number): string | null;
}

export function projectKey(recordId: string): string {
  return `gramophantom.project.${recordId}`;
}
export function setAsideKey(recordId: string): string {
  return `gramophantom.setaside.${recordId}`;
}
