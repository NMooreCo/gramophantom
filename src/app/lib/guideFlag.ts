// The Seance_Guide's "seen" flag (first-visit R3). Takes its storage as an argument and never throws.
export interface GuideStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const GUIDE_FLAG_KEY = "gramophantom.guide.seen";

export function guideFlagSet(storage: GuideStorage | null): boolean {
  if (storage === null) return false;
  try {
    return storage.getItem(GUIDE_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

export function setGuideFlag(storage: GuideStorage | null): void {
  if (storage === null) return;
  try {
    storage.setItem(GUIDE_FLAG_KEY, "1");
  } catch {
    /* full or blocked: the caller keeps the guide closed for the page session */
  }
}