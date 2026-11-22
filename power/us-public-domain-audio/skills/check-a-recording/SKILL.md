---
name: check-a-recording
description: Collect the facts the Gramophantom rights gate needs for a US recording issued from 1923 to 1946, call check_public_domain, and read the result. Use when someone asks whether an old record is in the public domain, whether it is safe to sample, or when its copyright term ends.
---

# Check a recording

The gate says whether a US record is public domain in the US on a given date. It needs facts with dated evidence. Your job is to find those facts honestly, pass them to `check_public_domain`, and report what the gate says. This is our reading of US law, not legal advice.

The full rules are in [references/rights-rules.md](references/rights-rules.md). Read them before you start.

## Scope

- US recordings issued from 1923 to 1946. Before 1923 the recording is already free, and after 1946 it is locked, but the gate still needs the song facts.
- A recording and its song are separate. Both must be free. A recording from 1925 can still carry a song that is protected.
- Never work out the answer yourself and never hard-code a cutoff year. The cutoffs move every January 1. The gate computes every term.

## Step 1: Collect the facts

Research one side at a time. For each fact, write down the value, a confidence, and the source link with a short quote you copied from the page. Never write a quote from memory.

| Fact | What it is | Where to look |
| --- | --- | --- |
| `recording.issueYear` | The year the disc went on sale. Not the recording date. Both sides of a disc share it. | A dated label release list, a dated ad, catalogue or review, or a dated report of the release. |
| `recording.catalogNumber` | The label's catalogue number for the disc, as printed. A string, not a fact with confidence. | The same sources, or the Discography of American Historical Recordings (DAHR). |
| `recording.sourceUrl` | A page that shows the record. | The DAHR matrix page or the dated source you found. |
| `recording.isUSIssue` | True when this is a US issue. | The label's country and the issue source. A foreign pressing is locked. |
| `song.rightsYear` | The EARLIER of the year the song was first published and the year it was first registered in the US. | The Catalog of Copyright Entries (CCE). Selling records before 1978 did not publish the song, so a song known only from records is not free by default. |
| `song.isTraditional` | True when the tune is traditional. | A composer credit of "traditional" or a source that says so. |
| `song.versionRegistration` | `{ year }` when someone registered the version on the record as a new song or an arrangement. `null` (at high confidence) when you checked and found none. | The CCE. Do not guess. |

## Step 2: Set the confidence

Only `high` counts. Medium or low means uncertain, and uncertain means locked, so never round up.

Use `high` only when a dated primary source supports the fact: a CCE entry, a dated release list, a dated ad or a dated catalogue.

Issue year: when dated evidence shows the record was on sale by some date, use the year of the earliest such evidence, at `high`. An earlier true issue year only frees the record sooner, so this is safe.

These do NOT count as evidence of the issue year, so the fact stays `medium` or `low`, or `null`:

- neighbouring catalogue numbers
- the recording date
- the date of the other side's recording
- a vague "coming soon"

A fact you could not find is `null`. Say so. Do not invent a value.

## Step 3: Call `check_public_domain`

Call the tool with `facts` and a `date` written `YYYY-MM-DD`. Use the day the person asked about, normally today.

Each fact except `catalogNumber` is `{ "value": ..., "confidence": "high" | "medium" | "low" }`, or `null` when unknown. Keys you leave out count as `null`. A key the gate does not know is an error, so the tool rejects typos.

```json
{
  "facts": {
    "recording": {
      "issueYear": { "value": 1925, "confidence": "high" },
      "catalogNumber": "14097-D",
      "sourceUrl": { "value": "https://adp.library.ucsb.edu/...", "confidence": "high" },
      "isUSIssue": { "value": true, "confidence": "high" }
    },
    "song": {
      "rightsYear": { "value": 1900, "confidence": "high" },
      "isTraditional": { "value": false, "confidence": "high" },
      "versionRegistration": { "value": null, "confidence": "high" }
    }
  },
  "date": "2027-01-01"
}
```

A traditional tune clears only when `isTraditional` is `high` AND `versionRegistration` is `high` with a `value` of `null`.

## Step 4: Read the result

The tool returns `{ date, result, notice }`. The `result` has:

- `status`: `cleared` or `locked`.
- `reason`: a plain sentence. Quote it.
- `freeOn`: the date the record becomes, or became, fully free. Present when `cleared`, and when `locked` for a running term.
- `recordingRule` and `songRule`: which rule applied and the date each term ends.
- `lockReason` (only when `locked`), the first of these that applies:

| `lockReason` | What it means | What to tell the person |
| --- | --- | --- |
| `foreign` | Not a US issue. | The gate does not clear foreign recordings. |
| `out-of-scope` | The recording is after 1946. | Locked. |
| `missing` | A needed fact is not known. | Name the missing fact and where to look for it. |
| `uncertain` | A fact is at medium or low confidence. | Name the fact and what dated source would make it `high`. |
| `recording-term-running` | The recording is still protected. | Give `freeOn`. |
| `song-term-running` | The song is still protected. | Give `freeOn`. |

- `provenance` (only when `cleared`): `sourceUrl`, `catalogNumber`, `issueYear`, `songRightsYear`. Keep it with the record. It is the evidence trail.

## Step 5: Report

Say plainly:

1. The answer: "public domain in the US" or "locked", and the date you asked about.
2. The rule that applied, and the `freeOn` date if there is one.
3. Each fact with its confidence and its source link. Mark every fact you could not verify.
4. "Our reading of US law, not legal advice."
5. Outside the US the song can still be protected. Ask the person to confirm US use before they sample.

If the result is `locked` because of missing or uncertain facts, say what to look up next. Do not call the tool again with a higher confidence unless you found the evidence.

## Other tools on the same server

- `search_recordings(query)` finds records in the shop that are already free, by title, performers or players.
- `get_rights_evidence(id)` returns the gate result and every piece of evidence for one of those records.
- `list_newly_free(year)` lists the records that became free on January 1 of that year.

These show only records that are public domain in the US today. A record that is still locked, or arriving, does not appear in them. Use `check_public_domain` for those.
