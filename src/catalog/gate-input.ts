import type { DiscInput, GateInput, SongInput } from "../rights/index.js";
import type { StoredDisc, StoredSide } from "./types.js";

function songOf(side: StoredSide): SongInput {
  return {
    rightsYear: side.song.rightsYear,
    isTraditional: side.song.isTraditional,
    versionRegistration: side.song.versionRegistration,
  };
}

export type GateRequest =
  | { kind: "disc"; input: DiscInput }
  | { kind: "single"; input: GateInput };

/**
 * Turns a stored disc into the rights gate's input. Two sides give a `DiscInput`
 * (so both sides share the disc's issue facts), one side gives a `GateInput`.
 * Facts that are `null` are passed through untouched.
 */
export function toGateRequest(disc: StoredDisc): GateRequest {
  const [first, second] = disc.sides;
  if (second !== undefined) {
    return {
      kind: "disc",
      input: {
        issueYear: disc.issueYear,
        catalogNumber: disc.catalogNumber,
        isUSIssue: disc.isUSIssue,
        sideA: { song: songOf(first), sourceUrl: first.sourceUrl },
        sideB: { song: songOf(second), sourceUrl: second.sourceUrl },
      },
    };
  }
  return {
    kind: "single",
    input: {
      recording: {
        issueYear: disc.issueYear,
        catalogNumber: disc.catalogNumber,
        isUSIssue: disc.isUSIssue,
        sourceUrl: first.sourceUrl,
      },
      song: songOf(first),
    },
  };
}
