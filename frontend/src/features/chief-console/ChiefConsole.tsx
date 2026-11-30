import {
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  GitBranch,
  ShieldAlert,
  Wrench,
} from "lucide-react";
import { useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import type {
  ChiefExecutionEvent,
  StreamIntegrityStatus,
} from "../../services/sseClient";
import type {
  AgentRoleId,
  DivisionId,
  EvacuationPlanResponse,
} from "../../types/contracts";

interface AgentCatalogSpec {
  agent_id: AgentRoleId;
  role_key: string;
  title: string;
  scope: DivisionId | "CHIEF" | "INDEPENDENT_GATE" | "BRIEFING_APPROVAL";
  division_label: string;
  upstream_dependencies: AgentRoleId[];
}

const CORE_AGENTS: AgentCatalogSpec[] = [
  {
    agent_id: "AGT-01",
    role_key: "chief_coordinator",
    title: "CHIEF Master Orchestrator",
    scope: "CHIEF",
    division_label: "CHIEF Apex Supervisor",
    upstream_dependencies: [],
  },
  {
    agent_id: "AGT-02",
    role_key: "coordinator",
    title: "Coordinator / Hazard Analyst",
    scope: "DIV-01",
    division_label: "DIV-01 · Environmental Intelligence",
    upstream_dependencies: ["AGT-01"],
  },
  {
    agent_id: "AGT-03",
    role_key: "exposure_assessor",
    title: "Sensing & Exposure Assessor",
    scope: "DIV-02",
    division_label: "DIV-02 · Human Evacuation",
    upstream_dependencies: ["AGT-01", "AGT-02"],
  },
  {
    agent_id: "AGT-04",
    role_key: "route_strategist",
    title: "Forecast & Route Strategist",
    scope: "DIV-03",
    division_label: "DIV-03 · Routing & Accessibility",
    upstream_dependencies: ["AGT-02", "AGT-03"],
  },
  {
    agent_id: "AGT-05",
    role_key: "shelter_allocator",
    title: "Shelter & Livestock Allocator",
    scope: "DIV-04",
    division_label: "DIV-04 · Livestock & Resources",
    upstream_dependencies: ["AGT-03"],
  },
  {
    agent_id: "AGT-06",
    role_key: "operations_planner",
    title: "Operations & Livestock Planner",
    scope: "DIV-05",
    division_label: "DIV-05 · Operations Synthesis",
    upstream_dependencies: ["AGT-02", "AGT-03", "AGT-04", "AGT-05"],
  },
  {
    agent_id: "AGT-07",
    role_key: "safety_verifier",
    title: "Independent Safety Critic",
    scope: "INDEPENDENT_GATE",
    division_label: "Non-Overridable Safety & Verification",
    upstream_dependencies: ["AGT-06"],
  },
  {
    agent_id: "AGT-08",
    role_key: "public_briefing_liaison",
    title: "Communication & Approval Liaison",
    scope: "BRIEFING_APPROVAL",
    division_label: "Communication & Accessibility",
    upstream_dependencies: ["AGT-07"],
  },
];

export interface ChiefConsoleProps {
  activePlan: EvacuationPlanResponse | null;
  liveEvents: ChiefExecutionEvent[];
  activeExecutionId?: string | null;
  streamIntegrity?: StreamIntegrityStatus;
  isMockMode: boolean;
}

/**
 * CHIEF Intelligence Console (`PRD-302` / Steps 5 & 6).
 * Consumes `ChiefExecutionEvent` telemetry aligned with Developer A's
 * `/api/v1/executions/{execution_id}/events` SSE stream.
 */
export function ChiefConsole({
  activePlan,
  liveEvents,
  activeExecutionId = null,
  streamIntegrity = "IDLE",
  isMockMode,
}: ChiefConsoleProps) {
  const [expandedAgentId, setExpandedAgentId] = useState<AgentRoleId | null>(
    "AGT-01"
  );

  if (!activePlan) {
    return (
      <section className="tts-panel" aria-label="CHIEF intelligence console">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <Bot size={18} aria-hidden="true" />
            CHIEF Intelligence Console
          </h2>
        </div>
        <EmptyState
          title="No CHIEF execution trace available"
          description="Launch a scenario to inspect the 8 core agents, 5 intelligence divisions, deterministic tool calls, and safety gate audit trail."
        />
      </section>
    );
  }

  return (
    <div className="tts-stack">
      <section
        className="tts-panel tts-stack"
        aria-label="CHIEF hierarchy and divisions"
      >
        <div className="tts-panel__header">
          <div>
            <h2 className="tts-panel__title">
              <Bot size={18} aria-hidden="true" />
              CHIEF Hierarchical Multi-Agent Console
            </h2>
            <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
              Plan <span className="mono">{activePlan.plan_id}</span>
              {activeExecutionId ? (
                <>
                  {" "}
                  &middot; Execution{" "}
                  <span className="mono">{activeExecutionId}</span>
                </>
              ) : null}{" "}
              &middot;{" "}
              <span className="tts-badge tts-badge--warning">
                {isMockMode
                  ? "FIXTURE EXECUTION TRACE (SIMULATED)"
                  : streamIntegrity === "REPLAY_OF_COMPLETED_EXECUTION"
                  ? "COMPLETED EXECUTION REPLAY (SSE)"
                  : liveEvents.length > 0
                  ? `LIVE SSE STREAM (${streamIntegrity})`
                  : `BACKEND SNAPSHOT TRACE (SSE: ${streamIntegrity})`}
              </span>
            </div>
          </div>
          <span className="tts-badge tts-badge--info">
            <GitBranch size={12} aria-hidden="true" />
            5 Divisions &middot; 8 Agents
          </span>
        </div>

        {streamIntegrity === "PARTIAL_STREAM_RESYNC_REQUIRED" ||
        streamIntegrity === "CONFLICT_DETECTED" ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>SSE Stream Warning ({streamIntegrity}):</strong> Event
            stream continuity was interrupted; authoritative plan snapshot
            refresh is required before trusting live telemetry.
          </div>
        ) : null}

        <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
          <strong>Execution Topology:</strong>{" "}
          <span className="mono">
            CHIEF (AGT-01) &rarr; [DIV-01..DIV-04 + ENG-01..04] &rarr; DIV-05
            (AGT-06) &rarr; Independent Safety Gate (AGT-07) &rarr; Liaison
            (AGT-08) &rarr; Human Official
          </span>
        </div>

        <div className="tts-stack">
          {CORE_AGENTS.map((agent) => {
            const traceEntries = activePlan.agent_trace.filter(
              (t) => t.agent_id === agent.agent_id
            );
            const sseForAgent = liveEvents.filter(
              (evt) => evt.agent_id === agent.agent_id
            );
            const divisionAssessment = activePlan.division_assessments.find(
              (d) => d.lead_agent === agent.agent_id
            );
            const hasCoordinatorRuntime =
              agent.agent_id === "AGT-02" &&
              (Boolean(activeExecutionId) || liveEvents.length > 0);
            const hasRoutingEngineReceipt =
              agent.agent_id === "AGT-04" &&
              activePlan.engine_receipts.some((r) => r.engine_id === "ENG-02");
            const isExpanded = expandedAgentId === agent.agent_id;
            const isGateBlocked =
              agent.agent_id === "AGT-07" &&
              !activePlan.safety_verification.passed;
            const hasActivity =
              traceEntries.length > 0 ||
              sseForAgent.length > 0 ||
              Boolean(divisionAssessment) ||
              hasCoordinatorRuntime ||
              hasRoutingEngineReceipt;

            const statusBadge = isGateBlocked ? (
              <span className="tts-badge tts-badge--critical">
                <ShieldAlert size={12} aria-hidden="true" />
                BLOCKED PLAN
              </span>
            ) : hasActivity ? (
              <span className="tts-badge tts-badge--verified">
                <CheckCircle2 size={12} aria-hidden="true" />
                COMPLETED
              </span>
            ) : (
              <span className="tts-badge tts-badge--neutral">NOT INVOKED</span>
            );

            return (
              <div
                key={agent.agent_id}
                style={{
                  border: "1px solid var(--tts-border-subtle)",
                  borderRadius: "var(--tts-radius-sm)",
                  background: "var(--tts-bg-subtle)",
                }}
              >
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() =>
                    setExpandedAgentId(isExpanded ? null : agent.agent_id)
                  }
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "0.75rem",
                    padding: "0.7rem 0.85rem",
                    border: "none",
                    background: "transparent",
                    cursor: "pointer",
                    textAlign: "left",
                    color: "inherit",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.5rem",
                    }}
                  >
                    {isExpanded ? (
                      <ChevronDown size={16} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={16} aria-hidden="true" />
                    )}
                    <span className="mono" style={{ fontWeight: 700 }}>
                      {agent.agent_id}
                    </span>
                    <strong>{agent.title}</strong>
                    <span
                      style={{
                        fontSize: "0.8rem",
                        color: "var(--tts-text-muted)",
                      }}
                    >
                      ({agent.division_label})
                    </span>
                  </div>
                  {statusBadge}
                </button>

                {isExpanded ? (
                  <div
                    style={{
                      padding: "0 0.9rem 0.85rem 2.2rem",
                      display: "grid",
                      gap: "0.45rem",
                      fontSize: "0.84rem",
                    }}
                  >
                    <div>
                      <strong>Role Key:</strong>{" "}
                      <span className="mono">{agent.role_key}</span> &middot;{" "}
                      <strong>Dependencies:</strong>{" "}
                      <span className="mono">
                        {agent.upstream_dependencies.length > 0
                          ? agent.upstream_dependencies.join(", ")
                          : "Root Orchestrator"}
                      </span>
                    </div>

                    {divisionAssessment ? (
                      <div className="tts-callout">
                        <div>
                          <strong>Division Decision Summary:</strong>{" "}
                          {divisionAssessment.summary}
                        </div>
                        <div
                          className="mono"
                          style={{ fontSize: "0.78rem", marginTop: "0.25rem" }}
                        >
                          Calculation Refs:{" "}
                          {divisionAssessment.referenced_calculation_ids.join(
                            ", "
                          )}{" "}
                          &middot; Completed: {divisionAssessment.completed_at}
                        </div>
                        {divisionAssessment.warnings.length > 0 ? (
                          <div
                            style={{
                              color: "var(--tts-warning)",
                              marginTop: "0.25rem",
                            }}
                          >
                            Warnings: {divisionAssessment.warnings.join(" | ")}
                          </div>
                        ) : null}
                      </div>
                    ) : null}

                    {traceEntries.length > 0 ? (
                      <div>
                        <strong>Recorded Trace &amp; Tool Evidence:</strong>
                        <ul
                          style={{
                            margin: "0.3rem 0 0",
                            paddingLeft: "1.2rem",
                          }}
                        >
                          {traceEntries.map((entry, idx) => (
                            <li key={`${entry.agent_id}-${idx}`}>
                              <span className="mono">{entry.timestamp}</span>{" "}
                              &mdash; {entry.action}{" "}
                              {entry.tool_invocations.length > 0 ? (
                                <span className="mono">
                                  [tools: {entry.tool_invocations.join(", ")}]
                                </span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div style={{ color: "var(--tts-text-muted)" }}>
                        No trace entry emitted for this agent in the current
                        plan snapshot.
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </section>

      <section
        className="tts-panel tts-stack"
        aria-label="Deterministic engine receipts"
      >
        <div className="tts-panel__header">
          <h3 className="tts-panel__title">
            <Wrench size={17} aria-hidden="true" />
            Deterministic Tool &amp; Calculation Receipts (ENG-01..ENG-04)
          </h3>
          <span className="tts-badge tts-badge--verified">
            <Cpu size={12} aria-hidden="true" />
            100% DETERMINISTIC LINEAGE
          </span>
        </div>

        <div className="tts-table-wrap">
          <table className="tts-table">
            <thead>
              <tr>
                <th>Run ID (`calculation_ref`)</th>
                <th>Engine</th>
                <th>Version</th>
                <th>Input Digest</th>
                <th>Computed At</th>
              </tr>
            </thead>
            <tbody>
              {activePlan.engine_receipts.map((receipt) => (
                <tr key={receipt.engine_run_id}>
                  <td className="mono">{receipt.engine_run_id}</td>
                  <td className="mono">{receipt.engine_id}</td>
                  <td className="mono">{receipt.engine_version}</td>
                  <td className="mono">{receipt.input_digest}</td>
                  <td className="mono">{receipt.computed_at}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {liveEvents.length > 0 ? (
          <div>
            <h4 style={{ margin: "0.5rem 0", fontSize: "0.88rem" }}>
              {streamIntegrity === "REPLAY_OF_COMPLETED_EXECUTION"
                ? `Completed Execution Event Replay (${liveEvents.length} events)`
                : `Live SSE Execution Stream (${liveEvents.length} events)`}
            </h4>
            <ul
              style={{
                margin: 0,
                paddingLeft: "1.2rem",
                fontSize: "0.82rem",
              }}
            >
              {liveEvents.map((evt) => (
                <li key={evt.event_id}>
                  <span className="mono">
                    {evt.sequence !== undefined ? `#${evt.sequence} ` : ""}
                    [{evt.execution_id}] {evt.event_type} ({evt.state}){" "}
                    {evt.timestamp}
                  </span>{" "}
                  {evt.task_id ? (
                    <span className="mono">[task:{evt.task_id}] </span>
                  ) : null}
                  {evt.agent_id ? (
                    <span className="mono">[{evt.agent_id}]</span>
                  ) : null}{" "}
                  &mdash; {JSON.stringify(evt.payload)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </div>
  );
}
