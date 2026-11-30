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
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import type {
  ChiefExecutionEvent,
  StreamIntegrityStatus,
} from "../../services/sseClient";
import type {
  AgentRoleId,
  ChiefPlanProposedPayload,
  DivisionId,
  EvacuationPlanResponse,
  ExecutionStatusResponse,
  OperationalEventRecord,
} from "../../types/contracts";

interface AgentCatalogSpec {
  agent_id: AgentRoleId;
  role_key: string;
  title: string;
  scope: DivisionId | "CHIEF" | "INDEPENDENT_GATE" | "BRIEFING_APPROVAL";
  lead_division_id?: DivisionId;
  division_label: string;
  execution_nature: "Deterministic" | "Deterministic / LLM-assisted";
  upstream_dependencies: AgentRoleId[];
}

const CORE_AGENTS: AgentCatalogSpec[] = [
  {
    agent_id: "AGT-01",
    role_key: "chief_coordinator",
    title: "CHIEF Master Orchestrator",
    scope: "CHIEF",
    division_label: "CHIEF Apex Supervisor",
    execution_nature: "Deterministic",
    upstream_dependencies: [],
  },
  {
    agent_id: "AGT-02",
    role_key: "hazard_analyst",
    title: "Hazard Analyst",
    scope: "DIV-01",
    division_label: "DIV-01 · Environmental Intelligence",
    execution_nature: "Deterministic",
    upstream_dependencies: ["AGT-01"],
  },
  {
    agent_id: "AGT-03",
    role_key: "exposure_assessor",
    title: "Sensing & Exposure Assessor (DIV-01 Lead)",
    scope: "DIV-01",
    lead_division_id: "DIV-01",
    division_label: "DIV-01 · Environmental Intelligence",
    execution_nature: "Deterministic",
    upstream_dependencies: ["AGT-01"],
  },
  {
    agent_id: "AGT-04",
    role_key: "route_strategist",
    title: "Route Strategist",
    scope: "DIV-02",
    division_label: "DIV-02 · Human Evacuation",
    execution_nature: "Deterministic",
    upstream_dependencies: ["AGT-03"],
  },
  {
    agent_id: "AGT-05",
    role_key: "shelter_allocator",
    title: "Human Evacuation & Shelter Allocator (DIV-02 Lead)",
    scope: "DIV-02",
    lead_division_id: "DIV-02",
    division_label: "DIV-02 · Human Evacuation",
    execution_nature: "Deterministic",
    upstream_dependencies: ["AGT-03"],
  },
  {
    agent_id: "AGT-06",
    role_key: "operations_planner",
    title: "Livestock & Resources Planner (DIV-03 Lead)",
    scope: "DIV-03",
    lead_division_id: "DIV-03",
    division_label: "DIV-03 · Livestock & Resources",
    execution_nature: "Deterministic",
    upstream_dependencies: ["AGT-03"],
  },
  {
    agent_id: "AGT-08",
    role_key: "public_briefing_liaison",
    title: "Communication & Briefing Liaison (DIV-04 Lead)",
    scope: "BRIEFING_APPROVAL",
    lead_division_id: "DIV-04",
    division_label: "DIV-04 · Communication & Accessibility",
    execution_nature: "Deterministic / LLM-assisted",
    upstream_dependencies: ["AGT-03", "AGT-05", "AGT-06"],
  },
  {
    agent_id: "AGT-07",
    role_key: "safety_verifier",
    title: "Independent Safety Verifier (DIV-05 Lead)",
    scope: "INDEPENDENT_GATE",
    lead_division_id: "DIV-05",
    division_label: "DIV-05 · Independent Safety & Verification",
    execution_nature: "Deterministic",
    upstream_dependencies: ["AGT-03", "AGT-05", "AGT-06", "AGT-08"],
  },
];

export interface ChiefConsoleProps {
  activePlan: EvacuationPlanResponse | null;
  liveEvents: ChiefExecutionEvent[];
  operationalEvents?: OperationalEventRecord[];
  executionStatus?: ExecutionStatusResponse | null;
  activeExecutionId?: string | null;
  streamIntegrity?: StreamIntegrityStatus;
  isMockMode: boolean;
}

/**
 * CHIEF Intelligence Console (`PRD-302` + `C13`).
 * Consumes `ChiefExecutionEvent` telemetry (`/api/v1/executions/{execution_id}/events`),
 * persisted `chief_reasoning` (`/api/v1/executions/{execution_id}`), and
 * persisted `chief.plan_proposed` / `safety.verdict` records (`/api/v1/events`).
 */
export function ChiefConsole({
  activePlan,
  liveEvents,
  operationalEvents = [],
  executionStatus = null,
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

  const chiefPlanEvent =
    operationalEvents.find(
      (evt) =>
        evt.event_type === "chief.plan_proposed" &&
        (evt.plan_id === activePlan.plan_id ||
          (activeExecutionId !== null && evt.execution_id === activeExecutionId))
    ) ?? null;
  const chiefPlanPayload =
    (chiefPlanEvent?.payload as Partial<ChiefPlanProposedPayload> | undefined) ??
    null;
  const reasoning = executionStatus?.chief_reasoning ?? null;
  const effectivePlanMode =
    reasoning?.plan_mode ??
    chiefPlanPayload?.plan_mode ??
    (activePlan.execution_mode?.startsWith("chief_llm:")
      ? "llm_bounded_plan"
      : "deterministic_fallback");
  const effectiveAccepted =
    reasoning?.accepted ?? chiefPlanPayload?.accepted ?? null;
  const effectiveFallbackReason =
    reasoning?.fallback_reason ?? chiefPlanPayload?.fallback_reason ?? null;
  const effectiveDraft = reasoning
    ? {
        risk_assessment: reasoning.risk_assessment ?? undefined,
        prioritized_divisions: reasoning.prioritized_divisions,
        selected_tools: reasoning.selected_tools,
        rationale: reasoning.rationale ?? undefined,
      }
    : chiefPlanPayload?.draft ?? null;
  const derivedProviderIdentity =
    reasoning?.provider_identity ??
    chiefPlanPayload?.provider_identity ??
    (activePlan.execution_mode?.startsWith("chief_llm:")
      ? activePlan.execution_mode.slice("chief_llm:".length)
      : "deterministic");
  const chiefToolInvocations = Array.from(
    new Set(activePlan.agent_trace.flatMap((t) => t.tool_invocations))
  );

  return (
    <div className="tts-stack">
      <div className="tts-page-hero">
        <div>
          <div className="tts-page-hero__eyebrow">
            COMMAND · HIERARCHICAL ORCHESTRATION TRACE
          </div>
          <h2 className="tts-page-hero__title">
            <Bot size={22} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: "0.45rem" }} />
            CHIEF Hierarchical Multi-Agent Console
          </h2>
        </div>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
          <LifecycleStatusBadge
            status={activePlan.lifecycle_status}
            invalidated={Boolean(activePlan.invalidated_at)}
          />
          <span className="tts-badge tts-badge--info">
            <GitBranch size={12} aria-hidden="true" />
            5 Divisions &middot; 8 Agents
          </span>
        </div>
      </div>

      <section
        className="tts-panel tts-stack"
        aria-label="CHIEF hierarchy and divisions"
      >
        <div className="tts-panel__header">
          <div style={{ fontSize: "0.82rem", color: "var(--tts-text-secondary)" }}>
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

        {streamIntegrity === "PARTIAL_STREAM_RESYNC_REQUIRED" ||
          streamIntegrity === "CONFLICT_DETECTED" ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>SSE Stream Warning ({streamIntegrity}):</strong> Event
            stream continuity was interrupted; authoritative plan snapshot
            refresh is required before trusting live telemetry.
          </div>
        ) : null}

        <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
          <div>
            <strong>Execution Topology:</strong>{" "}
            <span className="mono">
              CHIEF (AGT-01) &rarr; [DIV-01 (AGT-03 / ENG-01) &rarr; DIV-02
              (AGT-05 / ENG-02..04) &amp; DIV-03 (AGT-06) &rarr; DIV-04
              (AGT-08)] &rarr; DIV-05 Safety Gate (AGT-07) &rarr; Human Official
            </span>
          </div>
          <div style={{ marginTop: "0.25rem", color: "var(--tts-text-muted)" }}>
            <strong>Actual Execution Mode:</strong>{" "}
            <span className="mono">{activePlan.execution_mode ?? "unknown"}</span>{" "}
            &middot;{" "}
            <span className="tts-badge tts-badge--info">
              {activePlan.execution_mode?.startsWith("chief_llm:")
                ? `LLM-ASSISTED (${derivedProviderIdentity})`
                : "DETERMINISTIC FALLBACK"}
            </span>{" "}
            {streamIntegrity === "REPLAY_OF_COMPLETED_EXECUTION" ? (
              <span className="tts-badge tts-badge--neutral">
                COMPLETED-EXECUTION REPLAY
              </span>
            ) : null}
          </div>
        </div>

        <div
          className="tts-callout"
          style={{ fontSize: "0.82rem" }}
          role="region"
          aria-label="CHIEF bounded planning evidence"
        >
          <strong>CHIEF Bounded Execution Plan &amp; Reasoning Evidence:</strong>
          {isMockMode ? (
            <div style={{ marginTop: "0.25rem", color: "var(--tts-text-muted)" }}>
              Mock mode active; live Gemini bounded `ExecutionPlanDraft` telemetry
              is only emitted by integrated `/api/v1` execution.
            </div>
          ) : (
            <div style={{ display: "grid", gap: "0.25rem", marginTop: "0.3rem" }}>
              <div>
                <strong>Plan Mode:</strong>{" "}
                <span className="mono">{effectivePlanMode}</span>{" "}
                &middot; <strong>Model / Provider Identity:</strong>{" "}
                <span className="mono">{derivedProviderIdentity}</span> &middot;{" "}
                <strong>LLM Proposal Verdict:</strong>{" "}
                <span
                  className={`tts-badge ${
                    effectiveAccepted === true
                      ? "tts-badge--verified"
                      : "tts-badge--warning"
                  }`}
                >
                  {effectiveAccepted === true
                    ? "ACCEPTED"
                    : effectiveAccepted === false
                      ? "REJECTED / FALLBACK"
                      : "AWAITING EVENT PAYLOAD"}
                </span>
                {executionStatus ? (
                  <>
                    {" "}
                    &middot; <strong>Execution State:</strong>{" "}
                    <span className="mono">
                      {executionStatus.state} ({executionStatus.event_count} events)
                    </span>
                  </>
                ) : null}
              </div>
              {effectiveFallbackReason ? (
                <div>
                  <strong>Deterministic Fallback Reason:</strong>{" "}
                  {effectiveFallbackReason}
                </div>
              ) : null}
              {effectiveDraft &&
              (effectiveDraft.risk_assessment ||
                effectiveDraft.rationale ||
                effectiveDraft.prioritized_divisions?.length ||
                effectiveDraft.selected_tools?.length) ? (
                <div>
                  {effectiveDraft.risk_assessment ? (
                    <>
                      <strong>Risk Assessment:</strong>{" "}
                      {effectiveDraft.risk_assessment} &middot;{" "}
                    </>
                  ) : null}
                  <strong>Prioritized Divisions:</strong>{" "}
                  <span className="mono">
                    {effectiveDraft.prioritized_divisions?.join(", ") ?? "Canonical DAG"}
                  </span>{" "}
                  &middot; <strong>Selected Tools:</strong>{" "}
                  <span className="mono">
                    {effectiveDraft.selected_tools?.join(", ") ?? "N/A"}
                  </span>
                  {effectiveDraft.rationale
                    ? ` — Rationale: ${effectiveDraft.rationale}`
                    : ""}
                </div>
              ) : (
                <div style={{ color: "var(--tts-text-muted)" }}>
                  <strong>Enforced Canonical DAG:</strong>{" "}
                  <span className="mono">div1 &rarr; div2 &rarr; div3 &rarr; div4 &rarr; div5</span>{" "}
                  (Deterministic engine divisions `ENG-01`..`ENG-04` and safety gate `AGT-07` never run as free-form LLMs).
                </div>
              )}
              <div>
                <strong>Actual Tool Executions Recorded:</strong>{" "}
                <span className="mono">
                  {chiefToolInvocations.length > 0
                    ? chiefToolInvocations.join(", ")
                    : "None recorded"}
                </span>{" "}
                &middot; <strong>Engine Calculation Refs:</strong>{" "}
                <span className="mono">
                  {activePlan.engine_receipts.map((r) => r.engine_run_id).join(", ")}
                </span>{" "}
                &middot; <strong>Independent Safety Verdict:</strong>{" "}
                <span className="mono">
                  {activePlan.safety_verification.passed ? "PASSED" : "BLOCKED"}
                </span>
              </div>
            </div>
          )}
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
              (d) =>
                (agent.lead_division_id !== undefined &&
                  d.division_id === agent.lead_division_id) ||
                (agent.lead_division_id !== undefined &&
                  d.lead_agent === agent.agent_id &&
                  d.division_id === agent.lead_division_id)
            );
            const isExpanded = expandedAgentId === agent.agent_id;
            const isGateBlocked =
              agent.agent_id === "AGT-07" &&
              !activePlan.safety_verification.passed;

            const latestSse =
              sseForAgent.length > 0
                ? sseForAgent[sseForAgent.length - 1]
                : null;
            const hasFailed =
              sseForAgent.some(
                (evt) =>
                  evt.state === "FAILED" ||
                  evt.event_type === "task.failed" ||
                  evt.event_type === "execution.failed"
              );
            const isUnavailable = Boolean(
              divisionAssessment &&
              (divisionAssessment.warnings.some((w) =>
                w.toUpperCase().includes("UNAVAILABLE")
              ) ||
                divisionAssessment.summary.toLowerCase().includes("unavailable"))
            );
            const taskCompleted =
              Boolean(divisionAssessment) ||
              traceEntries.length > 0 ||
              sseForAgent.some(
                (evt) =>
                  evt.event_type === "task.completed" ||
                  evt.event_type === "division.completed" ||
                  evt.event_type === "safety.verified"
              ) ||
              (sseForAgent.length > 0 &&
                liveEvents.some(
                  (evt) => evt.event_type === "execution.completed"
                ));
            const isRunning =
              !hasFailed &&
              !isGateBlocked &&
              !taskCompleted &&
              latestSse !== null &&
              (latestSse.event_type === "task.started" ||
                latestSse.state === "RUNNING" ||
                latestSse.state === "PENDING" ||
                latestSse.state === "SAFETY_PENDING");
            const hasActivity =
              traceEntries.length > 0 ||
              sseForAgent.length > 0 ||
              Boolean(divisionAssessment);

            const effectiveModeLabel =
              agent.agent_id === "AGT-08" &&
                activePlan.execution_mode?.startsWith("chief_llm:")
                ? "LLM-assisted"
                : "Deterministic";

            const statusBadge = isGateBlocked ? (
              <span className="tts-badge tts-badge--critical">
                <ShieldAlert size={12} aria-hidden="true" />
                BLOCKED PLAN
              </span>
            ) : hasFailed ? (
              <span className="tts-badge tts-badge--critical">FAILED</span>
            ) : isUnavailable ? (
              <span className="tts-badge tts-badge--warning">
                UNAVAILABLE (DEFERRED)
              </span>
            ) : isRunning ? (
              <span className="tts-badge tts-badge--info">RUNNING</span>
            ) : hasActivity ? (
              <span className="tts-badge tts-badge--verified">
                <CheckCircle2 size={12} aria-hidden="true" />
                COMPLETED ({effectiveModeLabel})
              </span>
            ) : (
              <span className="tts-badge tts-badge--neutral">
                SKIPPED / NOT INVOKED
              </span>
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
