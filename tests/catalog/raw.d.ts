// Lets a test import a source file's text with `?raw` (a Vite feature).
declare module "*?raw" {
  const text: string;
  export default text;
}

// Vite's glob import, used to scan source files as text.
interface ImportMeta {
  glob<T = unknown>(
    pattern: string | string[],
    options?: { query?: string; eager?: boolean; import?: string },
  ): Record<string, T>;
}
