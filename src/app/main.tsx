import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// A one-page placeholder that proves the Worker serves the app as static assets.
// The shop screens arrive with the record-shop spec.
function Placeholder() {
  return (
    <main style={{ background: "#0d0a08", color: "#f2e3c6", minHeight: "100vh", padding: "4rem 1.5rem", fontFamily: "system-ui, sans-serif" }}>
      <h1>Gramophantom</h1>
      <p>The shop is closed for now. Come back when the lamps are lit.</p>
    </main>
  );
}

const root = document.getElementById("root");
if (root !== null) {
  createRoot(root).render(
    <StrictMode>
      <Placeholder />
    </StrictMode>,
  );
}
