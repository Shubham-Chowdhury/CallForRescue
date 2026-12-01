import { ChevronDown, ChevronRight, PanelRightClose, PanelRightOpen } from "lucide-react";
import { useState } from "react";
import type {
  ChiefPlanProposedPayload,
  EvacuationPlanResponse,
  ExecutionStatusResponse,
  OperationalEventRecord,
} from "../../types/contracts";

export interface ChiefExecutionRailProps {
  activePlan: EvacuationPlanResponse | null;
  executionStatus: ExecutionStatusResponse | null;
  operationalEvents: OperationalEventRecord[];
  activeExecutionId: string | null;
  isMockMode: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
}

interface GraphNodeItem {
  id: string;
  label: string;
  status: "completed" | "fallback" | "unavailable" | "blocked" | "idle";
  summaryLine: string;
  evidenceLines: string[];
}

/**
 * UI-01 Narrow Right-Side CHIEF Execution Graph Rail.
 * Renders real Gemini bounded planning evidence (`chief_reasoning` / `chief.plan_proposed`),
 * deterministic engine receipts (`ENG-01`..`ENG-04`), deferred `DIV-03`, and independent
 * `AGT-07` safety verification without fabricating timings or agent activity.
 */
export function ChiefExecutionRail({
  activePlan,
  executionStatus,
  operationalEvents,
  activeExecutionId,
  isMockMode,
  collapsed,
  onToggleCollapse,
}: ChiefExecutionRailProps) {
  const [expandedNodeId, setExpandedNodeId] = useState<string | null>(null);

  if (collapsed) {
    return (
      <aside className="tts-chief-rail" aria-label="CHIEF execution graph (collapsed)">
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: "0.75rem 0",
            gap: "0.75rem",
          }}
        >
          <button
            type="button"
            className="tts-hud-btn"
            aria-label="Expand CHIEF execution graph"
            onClick={onToggleCollapse}
          >
            <PanelRightOpen size={16} aria-hidden="true" />
          </button>
          <span
            className="mono"
            style={{
              writingMode: "vertical-rl",
              letterSpacing: "0.14em",
              fontSize: "0.68rem",
              color: "var(--tts-muted-grey)",
            }}
          >
            CHIEF GRAPH
          </span>
        </div>
      </aside>
    );
  }

  const chiefEvent =
    operationalEvents.find(
      (evt) =>
        evt.event_type === "chief.plan_proposed" &&
        activePlan !== null &&
        (evt.plan_id === activePlan.plan_id ||
          (activeExecutionId !== null && evt.execution_id === activeExecutionId))
    ) ?? null;
  const chiefPayload =
    (chiefEvent?.payload as Partial<ChiefPlanProposedPayload> | undefined) ?? null;
  const reasoning = executionStatus?.chief_reasoning ?? null;

  const nodes: GraphNodeItem[] = [];

  if (!activePlan) {
    nodes.push({
      id: "idle",
      label: "AWAITING SCENARIO",
      status: "idle",
      summaryLine: "No execution recorded",
      evidenceLines: [
        "Select a scenario or click Recalculate to dispatch CHIEF across DIV-01..DIV-05.",
      ],
    });
  } else {
    const planMode =
      reasoning?.plan_mode ??
      chiefPayload?.plan_mode ??
      (activePlan.execution_mode?.startsWith("chief_llm:")
        ? "llm_bounded_plan"
        : "deterministic_fallback");
    const providerId =
      reasoning?.provider_identity ??
      chiefPayload?.provider_identity ??
      (activePlan.execution_mode?.startsWith("chief_llm:")
        ? activePlan.execution_mode.slice("chief_llm:".length)
        : "deterministic");
    const accepted = reasoning?.accepted ?? chiefPayload?.accepted ?? false;
    const fallbackReason =
      reasoning?.fallback_reason ?? chiefPayload?.fallback_reason ?? null;

    const isGeminiAssisted =
      !isMockMode &&
      (planMode === "llm_bounded_plan" ||
        Boolean(activePlan.execution_mode?.startsWith("chief_llm:"))) &&
      accepted;

    nodes.push({
      id: "chief-planner",
      label: "CHIEF PLANNER",
      status: isGeminiAssisted ? "completed" : "fallback",
      summaryLine: isMockMode
        ? "Fixture simulation"
        : isGeminiAssisted
          ? `Gemini assisted · ${providerId}`
          : "Deterministic fallback",
      evidenceLines: [
        `Mode: ${planMode}`,
        `Provider: ${providerId}`,
        `Verdict: ${accepted ? "ACCEPTED" : "REJECTED / FALLBACK"}`,
        ...(fallbackReason ? [`Fallback: ${fallbackReason}`] : []),
        ...(reasoning?.risk_assessment
          ? [`Risk: ${reasoning.risk_assessment}`]
          : []),
        ...(reasoning?.rationale ? [`Rationale: ${reasoning.rationale}`] : []),
        ...(executionStatus
          ? [`State: ${executionStatus.state} (${executionStatus.event_count} events)`]
          : []),
      ],
    });

    const eng1 = activePlan.engine_receipts.find((r) => r.engine_id === "ENG-01");
    nodes.push({
      id: "eng-01",
      label: "HAZARD ENGINE",
      status: eng1 ? "completed" : "unavailable",
      summaryLine: eng1
        ? `ENG-01 · ${activePlan.hazard_impacts.length} zones`
        : "NOT RECORDED",
      evidenceLines: eng1
        ? [
            `Run: ${eng1.engine_run_id}`,
            `Version: v${eng1.engine_version} (deterministic: ${String(eng1.deterministic)})`,
            `Computed: ${eng1.computed_at}`,
            `Digest: ${eng1.input_digest.slice(0, 16)}…`,
          ]
        : ["No ENG-01 hazard calculation receipt recorded."],
    });

    const eng2 = activePlan.engine_receipts.find((r) => r.engine_id === "ENG-02");
    const availRoutes = activePlan.route_assessments.filter((r) => r.is_available).length;
    const blockedRoutes = activePlan.route_assessments.length - availRoutes;
    nodes.push({
      id: "eng-02",
      label: "ROUTE CONFIGURE",
      status: eng2 ? "completed" : "unavailable",
      summaryLine: eng2
        ? `${availRoutes} open · ${blockedRoutes} blocked`
        : "NOT RECORDED",
      evidenceLines: eng2
        ? [
            `Run: ${eng2.engine_run_id}`,
            `Routes: ${activePlan.route_assessments.length} assessed (${availRoutes} open, ${blockedRoutes} blocked)`,
            `Computed: ${eng2.computed_at}`,
          ]
        : ["No ENG-02 routing receipt recorded."],
    });

    const eng4 = activePlan.engine_receipts.find((r) => r.engine_id === "ENG-04");
    const eng3 = activePlan.engine_receipts.find((r) => r.engine_id === "ENG-03");
    const totalAssigned = activePlan.shelter_allocations.reduce(
      (s, a) => s + a.assigned_population,
      0
    );
    const totalOverflow = activePlan.shelter_allocations.reduce(
      (s, a) => s + a.unassigned_overflow,
      0
    );
    nodes.push({
      id: "eng-03-04",
      label: "SHELTER & TTS",
      status: eng3 && eng4 ? "completed" : "unavailable",
      summaryLine:
        eng3 && eng4
          ? `${totalAssigned.toLocaleString()} assigned · ${totalOverflow.toLocaleString()} unres.`
          : "INCOMPLETE RECEIPTS",
      evidenceLines: [
        ...(eng4 ? [`ENG-04: ${eng4.engine_run_id}`] : ["ENG-04: missing"]),
        ...(eng3 ? [`ENG-03: ${eng3.engine_run_id}`] : ["ENG-03: missing"]),
        `Conservation: ${totalAssigned.toLocaleString()} assigned + ${totalOverflow.toLocaleString()} unresolved`,
      ],
    });

    const div3 = activePlan.division_assessments.find(
      (d) => d.division_id === "DIV-03"
    );
    const div3Unavailable = Boolean(
      div3 &&
        (div3.warnings.some((w) => w.toUpperCase().includes("UNAVAILABLE")) ||
          div3.warnings.some((w) => w.toUpperCase().includes("SKIPPED")) ||
          div3.summary.toLowerCase().includes("unavailable"))
    );
    nodes.push({
      id: "div-03",
      label: "LIVESTOCK DIV-03",
      status: div3Unavailable ? "unavailable" : div3 ? "completed" : "unavailable",
      summaryLine: div3Unavailable
        ? "UNAVAILABLE (DEFERRED)"
        : div3
          ? "COMPLETED"
          : "SKIPPED / NOT INVOKED",
      evidenceLines: div3
        ? [div3.summary, ...div3.warnings]
        : ["DIV-03 not invoked for this scenario."],
    });

    const safetyPassed = activePlan.safety_verification.passed;
    const passedRules = activePlan.safety_verification.invariant_results.filter(
      (r) => r.passed
    ).length;
    nodes.push({
      id: "safety-verify",
      label: "SAFETY VERIFY",
      status: safetyPassed ? "completed" : "blocked",
      summaryLine: `${safetyPassed ? "PASSED" : "BLOCKED"} · ${passedRules}/${activePlan.safety_verification.invariant_results.length} rules`,
      evidenceLines: [
        `Gate: AGT-07 (override_permitted: ${String(activePlan.safety_verification.override_permitted)})`,
        `Report: ${activePlan.safety_verification.report_id}`,
        ...(activePlan.safety_verification.blocking_reasons.length > 0
          ? activePlan.safety_verification.blocking_reasons
          : ["All deterministic safety invariants verified. Human official approval remains required."]),
      ],
    });
  }

  const isGeminiMode =
    !isMockMode &&
    activePlan !== null &&
    Boolean(
      activePlan.execution_mode?.startsWith("chief_llm:") ||
        (reasoning?.plan_mode === "llm_bounded_plan" && reasoning.accepted)
    );

  return (
    <aside className="tts-chief-rail" aria-label="CHIEF execution graph">
      <div className="tts-chief-rail__header">
        <div>
          <h2 className="tts-chief-rail__title">CHIEF</h2>
          <div className="tts-chief-rail__sub">EXECUTION GRAPH</div>
          {activePlan ? (
            <div
              className={`tts-chief-mode-tag ${
                isGeminiMode ? "tts-chief-mode-tag--gemini" : ""
              }`}
            >
              {isMockMode
                ? "MOCK MODE"
                : isGeminiMode
                  ? "GEMINI ASSISTED"
                  : "DETERMINISTIC ENGINE"}
            </div>
          ) : null}
        </div>
        <button
          type="button"
          className="tts-hud-btn"
          aria-label="Collapse CHIEF execution graph"
          onClick={onToggleCollapse}
        >
          <PanelRightClose size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="tts-chief-graph">
        {nodes.map((node) => {
          const isOpen = expandedNodeId === node.id;
          return (
            <div key={node.id} className="tts-chief-node">
              <span
                className={`tts-chief-node__dot tts-chief-node__dot--${node.status}`}
                aria-hidden="true"
              />
              <button
                type="button"
                className="tts-chief-node__trigger"
                aria-expanded={isOpen}
                onClick={() => setExpandedNodeId(isOpen ? null : node.id)}
              >
                <span className="tts-chief-node__name">
                  <span>{node.label}</span>
                  {isOpen ? (
                    <ChevronDown size={13} aria-hidden="true" />
                  ) : (
                    <ChevronRight size={13} aria-hidden="true" />
                  )}
                </span>
                <span className="tts-chief-node__meta">{node.summaryLine}</span>
              </button>
              {isOpen ? (
                <div className="tts-chief-node__evidence">
                  {node.evidenceLines.map((line, i) => (
                    <div key={`${node.id}-${i}`}>{line}</div>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
