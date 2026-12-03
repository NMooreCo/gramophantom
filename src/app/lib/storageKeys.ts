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

// The Shape panel's open/closed flag (better-songs R15). One key for every record.
// Stored value "1" means open. Closing removes the key, so closed is the absence of a value.
const SHAPE_OPEN_VALUE = "1";

export function shapeFlagKey(): string {
  return "gramophantom.shape.open";
}

/** Open only when the stored value is exactly "1". Closed for anything else, null storage, or a throw. */
export function readShapeFlag(storage: StorageLike | null): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(shapeFlagKey()) === SHAPE_OPEN_VALUE;
  } catch {
    return false;
  }
}

/** Writes "1" to open, removes the key to close. Never throws. */
export function writeShapeFlag(storage: StorageLike | null, open: boolean): void {
  if (storage === null) return;
  try {
    if (open) storage.setItem(shapeFlagKey(), SHAPE_OPEN_VALUE);
    else storage.removeItem(shapeFlagKey());
  } catch {
    /* full or blocked: the panel keeps its state for the page session */
  }
}
