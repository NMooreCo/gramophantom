// Wrapper only: builds the FileNameParts for a bounce and lets exportFileName
// clean and cap them. fileName.ts itself is not touched.
import { exportFileName } from "../../lib/fileName";

export interface BounceRecord {
  artist: string;
  title: string;
  year: number | string;
}

export type BounceTarget = "song" | { scene: string };

export function bounceKind(target: BounceTarget): string {
  return target === "song" ? "song" : `scene-${target.scene.toLowerCase()}`;
}

export function bounceFileName(record: BounceRecord, target: BounceTarget): string {
  return exportFileName(
    {
      artist: record.artist,
      title: record.title,
      year: String(record.year),
      kind: bounceKind(target),
    },
    ".wav",
  );
}
