// The Share_Control (song-sharing R1.2 to R1.9): "Share this song" sends the current Project, and
// only that, to the Songs_API and shows the link with a Copy button. It holds no song state; the
// caller passes a getter for the Project text (see shareProjectText).

import { useId, useRef, useState } from "react";
import { ApiError } from "../../api/client.js";
import type { ShareResult } from "../../api/client.js";
import { canonicalizeSharedProject } from "../../audio/sharedProject.js";
import { serializeProject } from "../../audio/projectSchema.js";
import type { ProjectFile } from "../../audio/projectSchema.js";
import "./sharecontrol.css";

export const SHARE_LABEL = "Share this song";
export const SENDING_TEXT = "Sending\u2026";
export const LINK_COPIED = "Link copied";
export const COPY_BY_HAND = "Copy the link by hand";
export const TOO_MANY = "Too many songs have been shared just now. Try again later.";
export const SHARE_FAILED = "This song can't be shared right now.";

const LINK_PREFIX = "https://gramophantom.com/#/song/";

/**
 * The text a share sends: the Project with every Free_Text_Field at its Neutral_Default (the same pure
 * function the Worker uses; guest titles stay as sent, the Worker takes them from the catalog), serialized.
 * Throws when an Identifier_Field is out of shape; the control treats that as the generic failure.
 */
export function shareProjectText(project: ProjectFile): string {
  const out = canonicalizeSharedProject(project, () => null);
  if (!out.ok) throw new Error("not shareable");
  return serializeProject(out.project);
}

export interface ShareControlProps {
  /** Returns the text to send; may throw, which reads as the generic failure. */
  projectText: () => string;
  api: { shareSong: (projectText: string, signal?: AbortSignal) => Promise<ShareResult> };
  /** The Live_Region announcer. */
  announce: (text: string) => void;
  /** Clipboard write; defaults to navigator.clipboard.writeText. */
  writeClipboard?: (text: string) => Promise<void>;
}

type Phase = "idle" | "sending" | "success" | "failure";

const defaultWrite = async (text: string): Promise<void> => {
  if (typeof navigator === "undefined" || !navigator.clipboard) throw new Error("no clipboard");
  await navigator.clipboard.writeText(text);
};

export function ShareControl({ projectText, api, announce, writeClipboard = defaultWrite }: ShareControlProps) {
  const [phase, setPhase] = useState<Phase>("idle");
  const [link, setLink] = useState("");
  const [status, setStatus] = useState("");
  const linkRef = useRef<HTMLElement | null>(null);
  const busy = useRef(false);
  const headingId = useId();

  const say = (text: string): void => {
    setStatus(text);
    announce(text);
  };

  const share = async (): Promise<void> => {
    if (busy.current) return;
    busy.current = true;
    setPhase("sending");
    setStatus("");
    try {
      const text = projectText();
      const result = await api.shareSong(text);
      setLink(`${LINK_PREFIX}${result.id}`);
      setPhase("success");
      say("Link ready.");
    } catch (e) {
      setPhase("failure");
      say(e instanceof ApiError && e.status === 429 ? TOO_MANY : SHARE_FAILED);
    } finally {
      busy.current = false;
    }
  };

  const selectLink = (): void => {
    const el = linkRef.current;
    if (!el || typeof document === "undefined" || typeof window.getSelection !== "function") return;
    const range = document.createRange();
    range.selectNodeContents(el);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  };

  const copy = async (): Promise<void> => {
    try {
      await writeClipboard(link);
      say(LINK_COPIED);
    } catch {
      selectLink();
      say(COPY_BY_HAND);
    }
  };

  const sending = phase === "sending";

  return (
    <section className="shc" aria-labelledby={headingId}>
      <h3 id={headingId} className="shc-heading">
        Share
      </h3>
      <div className="shc-row">
        <button type="button" className="shc-btn shc-btn-primary" disabled={sending} onClick={share}>
          {sending ? SENDING_TEXT : SHARE_LABEL}
        </button>
      </div>
      {phase === "success" ? (
        <div className="shc-row">
          <code ref={linkRef} className="shc-link">
            {link}
          </code>
          <button type="button" className="shc-btn" onClick={copy}>
            Copy
          </button>
        </div>
      ) : null}
      <p role="status" className={phase === "failure" ? "shc-status shc-status-warn" : "shc-status"}>
        {status}
      </p>
    </section>
  );
}
