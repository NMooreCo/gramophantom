// Lets a test import a source file's text with `?raw` (a Vite feature).
declare module "*?raw" {
  const text: string;
  export default text;
}
