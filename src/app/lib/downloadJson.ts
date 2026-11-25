// A small JSON download: a Blob, an object URL and an anchor click. The document and the URL
// functions are injectable so it can be tested without a browser.

export interface DownloadAnchor {
  href: string;
  download: string;
  click(): void;
}

export interface DownloadDocument {
  createElement(tag: "a"): DownloadAnchor;
}

export interface DownloadUrl {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

export interface DownloadDeps {
  doc: DownloadDocument;
  url: DownloadUrl;
}

/** Saves `value` as a pretty-printed JSON file named `fileName`, then revokes the object URL. */
export function downloadJson(
  fileName: string,
  value: unknown,
  deps: DownloadDeps = { doc: document as unknown as DownloadDocument, url: URL },
): void {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: "application/json" });
  const href = deps.url.createObjectURL(blob);
  try {
    const a = deps.doc.createElement("a");
    a.href = href;
    a.download = fileName;
    a.click();
  } finally {
    deps.url.revokeObjectURL(href);
  }
}
