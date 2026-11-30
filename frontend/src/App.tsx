import { CONTRACT_VERSION } from "./types/contracts";

/**
 * Minimal Phase 00 placeholder shell.
 * Full Product UI implementation is deferred to Phase 01+ (`PRD-103`, `PRD-301`, `PRD-302`).
 */
export function App() {
  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem" }}>
      <div
        role="alert"
        style={{
          padding: "0.75rem 1rem",
          border: "1px solid #d97706",
          backgroundColor: "#fef3c7",
          marginBottom: "1.5rem",
        }}
      >
        <strong>PROTOTYPE DECISION-SUPPORT SYSTEM:</strong> Operates with
        historical or simulated data only. Requires independent safety
        verification and authorized human official approval before publication.
      </div>
      <h1>Time-to-Safety V3.0 (CallForRescue)</h1>
      <p>
        Phase 00 Collaborative Foundation Shell &mdash; Contract Version{" "}
        <code>{CONTRACT_VERSION}</code>.
      </p>
    </main>
  );
}
