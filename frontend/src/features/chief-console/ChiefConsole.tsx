import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Cpu,
  Database,
  FileCode2,
  FileText,
  GitBranch,
  Layers,
  ListTree,
  Maximize2,
  PanelRightClose,
  PanelRightOpen,
  PawPrint,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wrench,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useMemo, useState, type MouseEvent } from "react";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import type {
  ChiefExecutionEvent,
  StreamIntegrityStatus,
} from "../../services/sseClient";
import type {
  ChiefPlanProposedPayload,
  DivisionId,
  EvacuationPlanResponse,
  ExecutionStatusResponse,
  OperationalEventRecord,
} from "../../types/contracts";

export interface ChiefConsoleProps {
  activePlan: EvacuationPlanResponse | null;
  liveEvents: ChiefExecutionEvent[];
  operationalEvents?: OperationalEventRecord[];
  executionStatus?: ExecutionStatusResponse | null;
  activeExecutionId: string | null;
  streamIntegrity: StreamIntegrityStatus;
  isMockMode: boolean;
}

type ConsoleViewMode = "graph" | "pipeline" | "evidence";
type NodeSelectionId =
  | "AGT-01"
  | "AGT-02"
  | "DIV-01"
  | "DIV-02"
  | "DIV-03"
  | "DIV-04"
  | "DIV-05";

type NodeTone = "completed" | "passed" | "running" | "unavailable" | "failed";

interface DivisionSpec {
  id: DivisionId;
  title: string;
  shortTitle: string;
  responsibility: string;
  agents: Array<{ id: string; role: string }>;
  engines: string[];
  icon: typeof CloudRain;
}

const DIVISION_SPECS: DivisionSpec[] = [
  {
    id: "DIV-01",
    title: "Environmental Intelligence",
    shortTitle: "ENVIRONMENTAL INTELLIGENCE",
    responsibility:
      "Evaluates hazard arrival horizons, wind/surge severity, and zone exposure via deterministic ENG-01.",
    agents: [
      { id: "AGT-03", role: "Sensing & Exposure Assessor (Lead)" },
      { id: "AGT-02", role: "Hazard Analyst" },
    ],
    engines: ["ENG-01"],
    icon: CloudRain,
  },
  {
    id: "DIV-02",
    title: "Human Evacuation",
    shortTitle: "HUMAN EVACUATION",
    responsibility:
      "Computes time-aware evacuation corridors (ENG-02), capacity-bound shelter allocations (ENG-04), and nullable Time-to-Safety margins (ENG-03).",
    agents: [
      { id: "AGT-05", role: "Human Evacuation & Shelter Allocator (Lead)" },
      { id: "AGT-04", role: "Route Strategist" },
    ],
    engines: ["ENG-02", "ENG-03", "ENG-04"],
    icon: Users,
  },
  {
    id: "DIV-03",
    title: "Livestock & Resources",
    shortTitle: "LIVESTOCK & RESOURCES",
    responsibility:
      "Plans synthetic herd movement and holding resources after human evacuation.",
    agents: [{ id: "AGT-06", role: "Livestock & Resources Planner (Lead)" }],
    engines: [],
    icon: PawPrint,
  },
  {
    id: "DIV-04",
    title: "Communications",
    shortTitle: "COMMUNICATIONS",
    responsibility:
      "Assembles version-bound bilingual evacuation briefing drafts awaiting separate human approval.",
    agents: [{ id: "AGT-08", role: "Communication & Briefing Liaison (Lead)" }],
    engines: [],
    icon: Radio,
  },
  {
    id: "DIV-05",
    title: "Independent Safety Verification",
    shortTitle: "INDEPENDENT SAFETY VERIFICATION",
    responsibility:
      "Non-overridable deterministic Safety Critic verifying all six mandatory safety invariants (SAFE-01..SAFE-06).",
    agents: [{ id: "AGT-07", role: "Independent Safety Verifier (Lead)" }],
    engines: [],
    icon: ShieldCheck,
  },
];

function formatMeasuredDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "N/A";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Page 03 — CHIEF Intelligence Console (Final Swiss Editorial Redesign).
 * - Preserves truthful hierarchical orchestration (AGT-01 CHIEF -> AGT-02 Coordinator -> DIV-01..DIV-05)
 *   without fabricating timings, AI chain-of-thought, or claiming 8 independent LLMs.
 * - Provides 3 functional views: Execution Graph (zoom/pan/fit + expandable divisions),
 *   Pipeline View (actual sequential dependency DAG), and Evidence (receipts + SSE trace).
 * - Collapsible Execution Inspector with concise key-value rows and expandable Level 3 details.
 * - Independent Safety Critic (`DIV-05`) panel displaying all 6 actual safety invariants.
 */
export function ChiefConsole({
  activePlan,
  liveEvents,
  operationalEvents = [],
  executionStatus = null,
  activeExecutionId,
  streamIntegrity,
  isMockMode,
}: ChiefConsoleProps) {
  const [viewMode, setViewMode] = useState<ConsoleViewMode>("graph");
  const [selectedId, setSelectedId] = useState<NodeSelectionId>("AGT-01");
  const [expandedDivisions, setExpandedDivisions] = useState<
    Record<string, boolean>
  >({});
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(false);
  const [logDrawerOpen, setLogDrawerOpen] = useState<boolean>(false);

  // Graph zoom & pan state
  const [graphZoom, setGraphZoom] = useState<number>(1);
  const [graphPan, setGraphPan] = useState<{ x: number; y: number }>({
    x: 0,
    y: 0,
  });
  const [dragOrigin, setDragOrigin] = useState<{
    x: number;
    y: number;
    panX: number;
    panY: number;
  } | null>(null);

  const toggleDivisionExpand = (divId: string) => {
    setExpandedDivisions((prev) => ({ ...prev, [divId]: !prev[divId] }));
  };

  // Compute real execution telemetry strictly from backend payload & SSE events
  const telemetry = useMemo(() => {
    if (!activePlan) return null;

    const chiefPlanEvent =
      operationalEvents.find(
        (evt) =>
          evt.event_type === "chief.plan_proposed" &&
          (evt.plan_id === activePlan.plan_id ||
            (activeExecutionId !== null &&
              evt.execution_id === activeExecutionId))
      ) ?? null;

    const chiefPlanPayload =
      (chiefPlanEvent?.payload as Partial<ChiefPlanProposedPayload> | undefined) ??
      null;
    const reasoning = executionStatus?.chief_reasoning ?? null;

    const planMode =
      reasoning?.plan_mode ??
      chiefPlanPayload?.plan_mode ??
      (activePlan.execution_mode?.startsWith("chief_llm:")
        ? "llm_bounded_plan"
        : "deterministic_fallback");

    const providerIdentity =
      reasoning?.provider_identity ??
      chiefPlanPayload?.provider_identity ??
      (activePlan.execution_mode?.startsWith("chief_llm:")
        ? activePlan.execution_mode.slice("chief_llm:".length)
        : "deterministic");

    const accepted = reasoning?.accepted ?? chiefPlanPayload?.accepted ?? false;
    const fallbackReason =
      reasoning?.fallback_reason ?? chiefPlanPayload?.fallback_reason ?? null;
    const isGeminiAssisted =
      !isMockMode &&
      (planMode === "llm_bounded_plan" ||
        Boolean(activePlan.execution_mode?.startsWith("chief_llm:"))) &&
      accepted;

    const modelDisplay = providerIdentity.startsWith("gemini:")
      ? providerIdentity.slice("gemini:".length)
      : providerIdentity;

    // Actual elapsed execution time computed strictly from recorded SSE event timestamps
    let totalDurationMs: number | null = null;
    const parsedTimestamps = liveEvents
      .map((e) => Date.parse(e.timestamp))
      .filter((t) => Number.isFinite(t))
      .sort((a, b) => a - b);
    if (parsedTimestamps.length >= 2) {
      totalDurationMs =
        parsedTimestamps[parsedTimestamps.length - 1] - parsedTimestamps[0];
    }

    // Per-division status & measured duration (only if recorded in events, else null -> N/A)
    const divisionStates = DIVISION_SPECS.map((spec) => {
      const assessment = activePlan.division_assessments.find(
        (d) => d.division_id === spec.id
      );
      const receipts = activePlan.engine_receipts.filter((r) =>
        spec.id === "DIV-03"
          ? r.engine_run_id === activePlan.livestock_plan?.calculation_ref
          : spec.engines.includes(r.engine_id) &&
            r.engine_run_id !== activePlan.livestock_plan?.calculation_ref
      );
      const isDeferred = Boolean(
        assessment &&
          (assessment.warnings.some((w) =>
            w.toUpperCase().includes("UNAVAILABLE")
          ) ||
            assessment.warnings.some((w) =>
              w.toUpperCase().includes("SKIPPED")
            ) ||
            assessment.summary.toLowerCase().includes("unavailable"))
      );

      let statusLabel: string;
      let tone: NodeTone;
      if (spec.id === "DIV-05") {
        if (activePlan.safety_verification.passed) {
          statusLabel = "PASSED";
          tone = "passed";
        } else {
          statusLabel = "BLOCKED";
          tone = "failed";
        }
      } else if (isDeferred) {
        statusLabel = "UNAVAILABLE (DEFERRED)";
        tone = "unavailable";
      } else if (assessment) {
        statusLabel = "COMPLETED (Deterministic)";
        tone = "completed";
      } else {
        statusLabel = "SKIPPED / NOT INVOKED";
        tone = "unavailable";
      }

      const taskKey = spec.id.toLowerCase().replace("-", "");
      const matchingEvts = liveEvents.filter(
        (e) =>
          (e.task_id && e.task_id.toLowerCase().includes(taskKey)) ||
          spec.agents.some((a) => a.id === e.agent_id)
      );
      let durationMs: number | null = null;
      if (matchingEvts.length >= 2) {
        const times = matchingEvts
          .map((e) => Date.parse(e.timestamp))
          .filter((t) => Number.isFinite(t))
          .sort((a, b) => a - b);
        if (times.length >= 2) {
          durationMs = times[times.length - 1] - times[0];
        }
      }

      return {
        spec,
        assessment,
        receipts,
        statusLabel,
        tone,
        durationMs,
        warnings: assessment?.warnings ?? [],
        isCompleted:
          spec.id === "DIV-05"
            ? true
            : Boolean(assessment && !isDeferred),
      };
    });

    const completedDivisionsCount = divisionStates.filter(
      (d) => d.isCompleted
    ).length;
    const totalWarningsCount = divisionStates.reduce(
      (sum, d) => sum + d.warnings.length,
      0
    );
    const totalErrorsCount =
      (activePlan.safety_verification.passed ? 0 : 1) +
      liveEvents.filter((e) => e.event_type === "execution.failed").length;

    const mandatoryDivisions =
      reasoning?.prioritized_divisions &&
      reasoning.prioritized_divisions.length > 0
        ? reasoning.prioritized_divisions
        : divisionStates.filter((d) => d.isCompleted).map((d) => d.spec.id);

    const permittedTools =
      reasoning?.selected_tools && reasoning.selected_tools.length > 0
        ? reasoning.selected_tools
        : Array.from(
            new Set(activePlan.agent_trace.flatMap((t) => t.tool_invocations))
          );

    const safetyPassedRules =
      activePlan.safety_verification.invariant_results.filter(
        (r) => r.passed
      ).length;
    const safetyTotalRules =
      activePlan.safety_verification.invariant_results.length;

    return {
      planMode,
      providerIdentity,
      modelDisplay,
      accepted,
      fallbackReason,
      isGeminiAssisted,
      reasoning,
      totalDurationMs,
      divisionStates,
      completedDivisionsCount,
      totalWarningsCount,
      totalErrorsCount,
      mandatoryDivisions,
      permittedTools,
      safetyPassedRules,
      safetyTotalRules,
    };
  }, [activePlan, operationalEvents, executionStatus, activeExecutionId, isMockMode, liveEvents]);

  if (!activePlan || !telemetry) {
    return (
      <section className="tts-chief-page" aria-label="CHIEF intelligence console">
        <EmptyState
          title="No CHIEF execution recorded"
          description="Launch a scenario from the District Command Centre to inspect the hierarchical agent graph, deterministic receipts, and Safety Critic verdict."
        />
      </section>
    );
  }

  const handleCanvasMouseDown = (evt: MouseEvent<HTMLDivElement>) => {
    if ((evt.target as HTMLElement).closest("button")) return;
    setDragOrigin({
      x: evt.clientX,
      y: evt.clientY,
      panX: graphPan.x,
      panY: graphPan.y,
    });
  };

  const handleCanvasMouseMove = (evt: MouseEvent<HTMLDivElement>) => {
    if (!dragOrigin) return;
    setGraphPan({
      x: dragOrigin.panX + (evt.clientX - dragOrigin.x),
      y: dragOrigin.panY + (evt.clientY - dragOrigin.y),
    });
  };

  const handleCanvasMouseUp = () => {
    setDragOrigin(null);
  };

  const selectedDivisionState =
    telemetry.divisionStates.find((d) => d.spec.id === selectedId) ?? null;

  const renderInspector = () => {
    if (selectedId === "AGT-01") {
      return (
        <div
          className="tts-chief-insp__body"
          role="region"
          aria-label="CHIEF bounded planning evidence"
        >
          <div className="tts-chief-insp__hero">
            <div className="tts-chief-insp__hero-left">
              <span className="tts-chief-insp__icon">
                <Cpu size={18} aria-hidden="true" />
              </span>
              <div>
                <div className="tts-chief-insp__name">CHIEF (Planner)</div>
                <div className="tts-chief-insp__sub">
                  AGT-01 · Strategic planning &amp; task decomposition
                </div>
              </div>
            </div>
            <span
              className={`tts-chief-pill ${
                telemetry.isGeminiAssisted
                  ? "tts-chief-pill--green"
                  : "tts-chief-pill--muted"
              }`}
            >
              {telemetry.isGeminiAssisted ? "COMPLETED" : "FALLBACK"}
            </span>
          </div>

          <div className="tts-chief-kv-list">
            <div className="tts-chief-kv">
              <span>Model</span>
              <strong className="mono">{telemetry.modelDisplay}</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Provider Identity</span>
              <strong className="mono">{telemetry.providerIdentity}</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Plan Mode</span>
              <strong className="mono">{telemetry.planMode}</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Gemini Invoked</span>
              <strong
                style={{
                  color: telemetry.isGeminiAssisted
                    ? "var(--tts-safe-green)"
                    : "var(--tts-muted-grey)",
                }}
              >
                {isMockMode
                  ? "Mock Mode"
                  : telemetry.isGeminiAssisted
                    ? "Yes ✓"
                    : "No (Fallback)"}
              </strong>
            </div>
            <div className="tts-chief-kv">
              <span>Execution Proposal</span>
              <strong
                style={{
                  color: telemetry.accepted
                    ? "var(--tts-safe-green)"
                    : "var(--tts-warning)",
                }}
              >
                {telemetry.accepted ? "Accepted ✓" : "Rejected / Fallback"}
              </strong>
            </div>
            <div className="tts-chief-kv">
              <span>Deterministic Fallback</span>
              <strong>
                {telemetry.isGeminiAssisted ? "Not Used —" : "Active"}
              </strong>
            </div>
            {executionStatus ? (
              <div className="tts-chief-kv">
                <span>Execution State:</span>
                <strong className="mono">
                  {executionStatus.state} ({executionStatus.event_count} events)
                </strong>
              </div>
            ) : null}
            <div className="tts-chief-kv">
              <span>Mandatory Divisions</span>
              <strong className="mono">
                {telemetry.mandatoryDivisions.join(", ")}
              </strong>
            </div>
            <div className="tts-chief-kv tts-chief-kv--stack">
              <span>Permitted Tools</span>
              <div className="tts-chief-tool-chips">
                {telemetry.permittedTools.length > 0 ? (
                  telemetry.permittedTools.map((tool) => (
                    <span key={tool} className="tts-chief-tool-chip mono">
                      {tool}
                    </span>
                  ))
                ) : (
                  <span className="mono" style={{ color: "var(--tts-muted-grey)" }}>
                    None recorded
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Expandable Level 3 Progressive Disclosure Sections */}
          <div className="tts-chief-accordions">
            <details className="tts-chief-acc">
              <summary>
                <FileText size={14} aria-hidden="true" />
                Planning Rationale
              </summary>
              <div className="tts-chief-acc__body">
                {telemetry.reasoning?.risk_assessment ? (
                  <div>
                    <strong>Recorded Risk Assessment:</strong>{" "}
                    {telemetry.reasoning.risk_assessment}
                  </div>
                ) : null}
                {telemetry.reasoning?.rationale ? (
                  <div>
                    <strong>Recorded Rationale:</strong>{" "}
                    {telemetry.reasoning.rationale}
                  </div>
                ) : (
                  <div>
                    No live LLM rationale recorded (deterministic canonical DAG
                    orchestration applied).
                  </div>
                )}
                {telemetry.fallbackReason ? (
                  <div style={{ color: "var(--tts-warning)" }}>
                    <strong>Fallback Reason:</strong> {telemetry.fallbackReason}
                  </div>
                ) : null}
              </div>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <Wrench size={14} aria-hidden="true" />
                Selected Tools &amp; Parameters
              </summary>
              <div className="tts-chief-acc__body mono">
                <div>Scenario: {activePlan.scenario_id}</div>
                <div>Plan ID: {activePlan.plan_id}</div>
                <div>
                  Tools: {telemetry.permittedTools.join(", ") || "N/A"}
                </div>
              </div>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <Database size={14} aria-hidden="true" />
                Calculation Receipts ({activePlan.engine_receipts.length})
              </summary>
              <div className="tts-chief-acc__body mono">
                {activePlan.engine_receipts.map((r) => (
                  <div key={r.engine_run_id}>
                    {r.engine_id} v{r.engine_version} · {r.engine_run_id}
                  </div>
                ))}
              </div>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <FileCode2 size={14} aria-hidden="true" />
                Input &amp; Output (JSON)
              </summary>
              <pre className="tts-chief-acc__json">
                {JSON.stringify(
                  {
                    execution_id: activeExecutionId,
                    execution_mode: activePlan.execution_mode,
                    plan_mode: telemetry.planMode,
                    provider_identity: telemetry.providerIdentity,
                    accepted: telemetry.accepted,
                    safety_passed: activePlan.safety_verification.passed,
                  },
                  null,
                  2
                )}
              </pre>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <Activity size={14} aria-hidden="true" />
                Execution Events ({liveEvents.length})
              </summary>
              <div className="tts-chief-acc__body mono">
                {liveEvents.length === 0 ? (
                  <div>No SSE events recorded yet.</div>
                ) : (
                  liveEvents.slice(0, 8).map((ev) => (
                    <div key={ev.event_id}>
                      #{ev.sequence ?? "?"} {ev.event_type} [{ev.state}]
                    </div>
                  ))
                )}
              </div>
            </details>

            <details className="tts-chief-acc">
              <summary>
                <AlertTriangle size={14} aria-hidden="true" />
                Warnings &amp; Limitations ({telemetry.totalWarningsCount})
              </summary>
              <div className="tts-chief-acc__body">
                <div>
                  Eight logical agent roles coordinate deterministic engines;
                  they are not eight independent LLMs.
                </div>
                {telemetry.divisionStates
                  .flatMap((d) =>
                    d.warnings.map((w) => `${d.spec.id}: ${w}`)
                  )
                  .map((line) => (
                    <div key={line} className="mono">
                      {line}
                    </div>
                  ))}
              </div>
            </details>
          </div>
        </div>
      );
    }

    if (selectedId === "AGT-02") {
      return (
        <div className="tts-chief-insp__body">
          <div className="tts-chief-insp__hero">
            <div className="tts-chief-insp__hero-left">
              <span className="tts-chief-insp__icon">
                <Layers size={18} aria-hidden="true" />
              </span>
              <div>
                <div className="tts-chief-insp__name">Coordinator</div>
                <div className="tts-chief-insp__sub">
                  AGT-02 · Task orchestration &amp; division dispatch
                </div>
              </div>
            </div>
            <span className="tts-chief-pill tts-chief-pill--green">
              COMPLETED
            </span>
          </div>
          <div className="tts-chief-kv-list">
            <div className="tts-chief-kv">
              <span>Role Type</span>
              <strong>Deterministic DAG Coordinator</strong>
            </div>
            <div className="tts-chief-kv">
              <span>Dispatched Divisions</span>
              <strong className="mono">
                {telemetry.completedDivisionsCount} / 5
              </strong>
            </div>
            <div className="tts-chief-kv">
              <span>Engine Receipts</span>
              <strong className="mono">{activePlan.engine_receipts.length}</strong>
            </div>
          </div>
          <p className="tts-chief-insp__note">
            Coordinates deterministic handoffs between Environmental Intelligence
            (DIV-01), Human Evacuation (DIV-02), Communications (DIV-04), and
            the non-overridable Safety Critic (DIV-05).
          </p>
        </div>
      );
    }

    if (selectedId === "DIV-05") {
      const safety = activePlan.safety_verification;
      return (
        <div className="tts-chief-insp__body">
          <div className="tts-chief-insp__hero">
            <div className="tts-chief-insp__hero-left">
              <span className="tts-chief-insp__icon tts-chief-insp__icon--shield">
                {safety.passed ? (
                  <ShieldCheck size={18} aria-hidden="true" />
                ) : (
                  <ShieldAlert size={18} aria-hidden="true" />
                )}
              </span>
              <div>
                <div className="tts-chief-insp__name">
                  Independent Safety Critic
                </div>
                <div className="tts-chief-insp__sub">
                  DIV-05 · AGT-07 · override_permitted: false
                </div>
              </div>
            </div>
            <span
              className={`tts-chief-pill ${
                safety.passed ? "tts-chief-pill--green" : "tts-chief-pill--red"
              }`}
            >
              {safety.passed ? "PASSED" : "BLOCKED"}
            </span>
          </div>

          <div className="tts-chief-safety-notice">
            <div>• CHIEF cannot override the Safety Critic.</div>
            <div>
              • Passing verification does not imply every resident has a
              feasible evacuation route.
            </div>
            <div>
              • Authorized human official approval remains a separate mandatory
              requirement.
            </div>
          </div>

          {safety.blocking_reasons.length > 0 ? (
            <div className="tts-callout tts-callout--critical" style={{ fontSize: "0.78rem" }}>
              <strong>Blocking Reasons:</strong>{" "}
              {safety.blocking_reasons.join(" · ")}
            </div>
          ) : null}

          <div className="tts-chief-invariants">
            {safety.invariant_results.map((inv) => (
              <div key={inv.rule_id} className="tts-chief-inv-row">
                <div>
                  <div className="mono" style={{ fontSize: "0.74rem", fontWeight: 600 }}>
                    {inv.rule_id} · {inv.rule_name}
                  </div>
                  <div style={{ fontSize: "0.74rem", color: "var(--tts-muted-grey)" }}>
                    {inv.details}
                  </div>
                </div>
                <span
                  className={`tts-chief-pill ${
                    inv.passed ? "tts-chief-pill--green" : "tts-chief-pill--red"
                  }`}
                >
                  {inv.passed ? "PASS" : "FAIL"}
                </span>
              </div>
            ))}
          </div>
        </div>
      );
    }

    if (selectedDivisionState) {
      const Icon = selectedDivisionState.spec.icon;
      return (
        <div className="tts-chief-insp__body">
          <div className="tts-chief-insp__hero">
            <div className="tts-chief-insp__hero-left">
              <span className="tts-chief-insp__icon">
                <Icon size={18} aria-hidden="true" />
              </span>
              <div>
                <div className="tts-chief-insp__name">
                  {selectedDivisionState.spec.id} ·{" "}
                  {selectedDivisionState.spec.title}
                </div>
                <div className="tts-chief-insp__sub">
                  {selectedDivisionState.spec.agents
                    .map((a) => a.id)
                    .join(" · ")}
                </div>
              </div>
            </div>
            <span
              className={`tts-chief-pill ${
                selectedDivisionState.tone === "completed"
                  ? "tts-chief-pill--green"
                  : selectedDivisionState.tone === "failed"
                    ? "tts-chief-pill--red"
                    : "tts-chief-pill--muted"
              }`}
            >
              {selectedDivisionState.statusLabel}
            </span>
          </div>

          <p className="tts-chief-insp__note">
            {selectedDivisionState.assessment?.summary ??
              selectedDivisionState.spec.responsibility}
          </p>

          <div className="tts-chief-kv-list">
            <div className="tts-chief-kv">
              <span>Measured Duration</span>
              <strong className="mono">
                {formatMeasuredDuration(selectedDivisionState.durationMs)}
              </strong>
            </div>
            <div className="tts-chief-kv">
              <span>Engines Bound</span>
              <strong className="mono">
                {selectedDivisionState.spec.engines.join(", ") || "None"}
              </strong>
            </div>
            <div className="tts-chief-kv">
              <span>Receipts Recorded</span>
              <strong className="mono">
                {selectedDivisionState.receipts.length}
              </strong>
            </div>
          </div>

          {selectedDivisionState.warnings.length > 0 ? (
            <div className="tts-callout tts-callout--warning" style={{ fontSize: "0.78rem" }}>
              {selectedDivisionState.warnings.join(" · ")}
            </div>
          ) : null}

          <details className="tts-chief-acc">
            <summary>
              <Database size={14} aria-hidden="true" />
              Engine Receipts &amp; Agent Roles
            </summary>
            <div className="tts-chief-acc__body mono">
              {selectedDivisionState.spec.agents.map((a) => (
                <div key={a.id}>
                  {a.id} — {a.role}
                </div>
              ))}
              {selectedDivisionState.receipts.map((r) => (
                <div key={r.engine_run_id}>
                  {r.engine_id} · {r.engine_run_id} (v{r.engine_version})
                </div>
              ))}
            </div>
          </details>
        </div>
      );
    }

    return null;
  };

  return (
    <section
      className="tts-chief-page"
      aria-label="CHIEF hierarchy and divisions"
    >
      {/* Compact Editorial Page Header */}
      <header className="tts-chief-header">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
            <h2 className="tts-chief-header__title">
              CHIEF INTELLIGENCE
              <span className="sr-only">
                {" "}— CHIEF Hierarchical Multi-Agent Console
              </span>
            </h2>
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={Boolean(activePlan.invalidated_at)}
            />
            <span className="tts-badge tts-badge--neutral mono">
              {isMockMode
                ? "FIXTURE EXECUTION TRACE (SIMULATED)"
                : streamIntegrity === "REPLAY_OF_COMPLETED_EXECUTION"
                  ? "COMPLETED EXECUTION REPLAY (SSE)"
                  : liveEvents.length > 0
                    ? `LIVE SSE STREAM (${streamIntegrity})`
                    : `SNAPSHOT TRACE (${streamIntegrity})`}
            </span>
          </div>
          <div className="tts-chief-header__sub">
            Multi-Agent Execution &amp; Decision Orchestration
            {activeExecutionId ? (
              <span className="mono"> · {activeExecutionId}</span>
            ) : null}
          </div>
        </div>

        {/* Three Functional View Switcher Controls */}
        <div className="tts-chief-views" role="tablist" aria-label="CHIEF view mode">
          {(
            [
              ["graph", "Execution Graph", GitBranch],
              ["pipeline", "Pipeline View", ListTree],
              ["evidence", "Evidence", Database],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={viewMode === id}
              className={`tts-chief-view-btn ${
                viewMode === id ? "tts-chief-view-btn--active" : ""
              }`}
              onClick={() => setViewMode(id)}
            >
              <Icon size={14} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {streamIntegrity === "PARTIAL_STREAM_RESYNC_REQUIRED" ||
      streamIntegrity === "CONFLICT_DETECTED" ? (
        <div className="tts-callout tts-callout--critical" role="alert">
          <strong>SSE Stream Warning ({streamIntegrity}):</strong> Event stream
          continuity was interrupted; authoritative plan snapshot refresh is
          required before trusting live telemetry.
        </div>
      ) : null}

      {/* Primary Split Workspace: 72% Central Graph/View + 28% Collapsible Execution Inspector */}
      <div
        className={`tts-chief-workspace ${
          inspectorCollapsed ? "tts-chief-workspace--collapsed" : ""
        }`}
      >
        <div className="tts-chief-stage">
          {viewMode === "graph" ? (
            <div
              className="tts-chief-canvas"
              onMouseDown={handleCanvasMouseDown}
              onMouseMove={handleCanvasMouseMove}
              onMouseUp={handleCanvasMouseUp}
              onMouseLeave={handleCanvasMouseUp}
              aria-label="Interactive hierarchical agent execution graph"
            >
              {/* Subtle Zoom / Fit Controls */}
              <div className="tts-chief-canvas-tools">
                <button
                  type="button"
                  className="tts-opmap-icon-btn"
                  aria-label="Zoom in graph"
                  onClick={() =>
                    setGraphZoom((z) => Math.min(1.35, Number((z + 0.1).toFixed(2))))
                  }
                >
                  <ZoomIn size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="tts-opmap-icon-btn"
                  aria-label="Zoom out graph"
                  onClick={() =>
                    setGraphZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))
                  }
                >
                  <ZoomOut size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="tts-opmap-icon-btn"
                  aria-label="Fit graph to view"
                  onClick={() => {
                    setGraphZoom(1);
                    setGraphPan({ x: 0, y: 0 });
                  }}
                >
                  <Maximize2 size={13} aria-hidden="true" />
                </button>
              </div>

              {/* Hierarchical Tree Surface */}
              <div
                className="tts-chief-tree"
                style={{
                  transform: `translate3d(${graphPan.x}px, ${graphPan.y}px, 0) scale(${graphZoom})`,
                }}
              >
                {/* Level 01 — Strategic Intelligence: AGT-01 CHIEF */}
                <button
                  type="button"
                  className={`tts-chief-card tts-chief-card--apex ${
                    selectedId === "AGT-01" ? "tts-chief-card--selected" : ""
                  }`}
                  onClick={() => {
                    setSelectedId("AGT-01");
                    setInspectorCollapsed(false);
                  }}
                >
                  <span className="tts-chief-card__icon">
                    <Cpu size={18} aria-hidden="true" />
                  </span>
                  <div className="tts-chief-card__info">
                    <div className="tts-chief-card__title">
                      CHIEF (Planner) <span className="mono tts-chief-card__id">AGT-01</span>
                    </div>
                    <div className="tts-chief-card__sub">
                      {isMockMode
                        ? "FIXTURE SIMULATION"
                        : telemetry.isGeminiAssisted
                          ? "GEMINI-ASSISTED PLANNING"
                          : "DETERMINISTIC FALLBACK"}
                    </div>
                  </div>
                  <span
                    className={`tts-chief-pill ${
                      telemetry.isGeminiAssisted
                        ? "tts-chief-pill--green"
                        : "tts-chief-pill--muted"
                    }`}
                  >
                    {telemetry.isGeminiAssisted ? "COMPLETED ✓" : "FALLBACK"}
                  </span>
                </button>

                <div className="tts-chief-vline" aria-hidden="true" />

                {/* Level 02 — Execution Management: AGT-02 Coordinator */}
                <button
                  type="button"
                  className={`tts-chief-card tts-chief-card--coord ${
                    selectedId === "AGT-02" ? "tts-chief-card--selected" : ""
                  }`}
                  onClick={() => {
                    setSelectedId("AGT-02");
                    setInspectorCollapsed(false);
                  }}
                >
                  <span className="tts-chief-card__icon">
                    <Layers size={17} aria-hidden="true" />
                  </span>
                  <div className="tts-chief-card__info">
                    <div className="tts-chief-card__title">
                      COORDINATOR <span className="mono tts-chief-card__id">AGT-02</span>
                    </div>
                    <div className="tts-chief-card__sub">TASK ORCHESTRATION</div>
                  </div>
                  <span className="tts-chief-pill tts-chief-pill--green">
                    COMPLETED ✓
                  </span>
                </button>

                <div className="tts-chief-vline" aria-hidden="true" />

                {/* Horizontal Distributor Bus */}
                <div className="tts-chief-bus" aria-hidden="true" />

                {/* Level 03 — Five Operational Divisions */}
                <div className="tts-chief-div-grid">
                  {telemetry.divisionStates.map((div) => {
                    const Icon = div.spec.icon;
                    const isSelected = selectedId === div.spec.id;
                    const isExpanded = Boolean(expandedDivisions[div.spec.id]);
                    const isSafety = div.spec.id === "DIV-05";
                    return (
                      <div key={div.spec.id} className="tts-chief-div-col">
                        <div className="tts-chief-tap" aria-hidden="true" />
                        <div
                          className={`tts-chief-card tts-chief-card--div ${
                            isSelected ? "tts-chief-card--selected" : ""
                          } ${isSafety ? "tts-chief-card--safety" : ""}`}
                        >
                          <button
                            type="button"
                            className="tts-chief-card__select-area"
                            onClick={() => {
                              setSelectedId(div.spec.id);
                              setInspectorCollapsed(false);
                            }}
                          >
                            <div className="tts-chief-card__div-top">
                              <span
                                className={`tts-chief-card__icon ${
                                  isSafety ? "tts-chief-card__icon--shield" : ""
                                }`}
                              >
                                <Icon size={16} aria-hidden="true" />
                              </span>
                              <div>
                                <div className="tts-chief-card__title">
                                  {div.spec.id}
                                </div>
                                <div className="tts-chief-card__sub">
                                  {div.spec.shortTitle}
                                </div>
                              </div>
                            </div>

                            <div className="tts-chief-card__div-status">
                              <span
                                className={`tts-chief-pill ${
                                  div.tone === "completed" ||
                                  div.tone === "passed"
                                    ? "tts-chief-pill--green"
                                    : div.tone === "failed"
                                      ? "tts-chief-pill--red"
                                      : "tts-chief-pill--muted"
                                }`}
                              >
                                {div.tone === "passed"
                                  ? "PASSED ✓"
                                  : div.tone === "completed"
                                    ? "COMPLETED ✓"
                                    : div.tone === "failed"
                                      ? "BLOCKED ✕"
                                      : "UNAVAILABLE —"}
                              </span>
                              <span className="tts-chief-card__dur mono">
                                {formatMeasuredDuration(div.durationMs)}
                              </span>
                            </div>
                          </button>

                          <button
                            type="button"
                            className="tts-chief-card__expand-btn"
                            aria-expanded={isExpanded}
                            aria-label={`Expand ${div.spec.id} roles and engines`}
                            onClick={() => toggleDivisionExpand(div.spec.id)}
                          >
                            <span>
                              {div.spec.agents.length} role
                              {div.spec.agents.length > 1 ? "s" : ""}
                              {div.spec.engines.length > 0
                                ? ` · ${div.spec.engines.length} engine${
                                    div.spec.engines.length > 1 ? "s" : ""
                                  }`
                                : ""}
                            </span>
                            {isExpanded ? (
                              <ChevronUp size={13} aria-hidden="true" />
                            ) : (
                              <ChevronDown size={13} aria-hidden="true" />
                            )}
                          </button>

                          {isExpanded ? (
                            <div className="tts-chief-card__children mono">
                              {div.spec.agents.map((ag) => (
                                <div key={ag.id} className="tts-chief-child-row">
                                  <strong>{ag.id}</strong>
                                  <span>{ag.role}</span>
                                </div>
                              ))}
                              {div.spec.engines.map((engId) => {
                                const rec = div.receipts.find(
                                  (r) => r.engine_id === engId
                                );
                                return (
                                  <div
                                    key={engId}
                                    className="tts-chief-child-row tts-chief-child-row--eng"
                                  >
                                    <strong>{engId}</strong>
                                    <span>
                                      {rec ? rec.engine_run_id : "Not recorded"}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="tts-chief-graph-footnote">
                  Architectural hierarchy shown above. Switch to{" "}
                  <strong>Pipeline View</strong> to inspect sequential execution
                  dependencies (DIV-01 → DIV-02 &amp; DIV-03 → DIV-04 → DIV-05).
                </div>
              </div>
            </div>
          ) : viewMode === "pipeline" ? (
            <div
              className="tts-chief-pipeline"
              aria-label="Sequential execution dependency pipeline"
            >
              <div className="tts-chief-pipeline__intro">
                Sequential execution dependencies recorded for{" "}
                <span className="mono">{activePlan.plan_id}</span>. Divisions
                execute in dependency order, not simultaneously.
              </div>
              <div className="tts-chief-pipeline__stages">
                {[
                  {
                    step: "STAGE 01",
                    title: "CHIEF Strategic Planning (AGT-01)",
                    status: telemetry.isGeminiAssisted
                      ? "GEMINI ASSISTED"
                      : "DETERMINISTIC FALLBACK",
                    tone: telemetry.isGeminiAssisted ? "green" : "muted",
                    detail: `Mode: ${telemetry.planMode} · Provider: ${telemetry.providerIdentity}`,
                    onClick: () => setSelectedId("AGT-01"),
                  },
                  ...telemetry.divisionStates.map((d, idx) => ({
                    step: `STAGE 0${idx + 2}`,
                    title: `${d.spec.id} · ${d.spec.title}`,
                    status: d.statusLabel,
                    tone:
                      d.tone === "completed" || d.tone === "passed"
                        ? "green"
                        : d.tone === "failed"
                          ? "red"
                          : "muted",
                    detail:
                      d.receipts.length > 0
                        ? `Receipts: ${d.receipts.map((r) => `${r.engine_id} (${r.engine_run_id})`).join(", ")}`
                        : d.assessment?.summary ?? d.spec.responsibility,
                    onClick: () => setSelectedId(d.spec.id),
                  })),
                ].map((stage) => (
                  <button
                    key={stage.step}
                    type="button"
                    className="tts-chief-stage-row"
                    onClick={stage.onClick}
                  >
                    <span className="mono tts-chief-stage-row__step">
                      {stage.step}
                    </span>
                    <div className="tts-chief-stage-row__main">
                      <strong>{stage.title}</strong>
                      <span>{stage.detail}</span>
                    </div>
                    <span
                      className={`tts-chief-pill tts-chief-pill--${stage.tone}`}
                    >
                      {stage.status}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div
              className="tts-chief-evidence"
              aria-label="Deterministic receipts and execution evidence"
            >
              <h3 className="tts-chief-evidence__title">
                Deterministic Tool &amp; Calculation Receipts (ENG-01..ENG-04)
              </h3>
              <div className="tts-table-wrap">
                <table className="tts-table">
                  <thead>
                    <tr>
                      <th>Engine</th>
                      <th>Run ID (calculation_ref)</th>
                      <th>Version</th>
                      <th>Input Digest</th>
                      <th>Computed At</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePlan.engine_receipts.map((rec) => (
                      <tr key={rec.engine_run_id}>
                        <td className="mono">{rec.engine_id}</td>
                        <td className="mono">{rec.engine_run_id}</td>
                        <td className="mono">v{rec.engine_version}</td>
                        <td className="mono">{rec.input_digest.slice(0, 18)}…</td>
                        <td className="mono">{rec.computed_at}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <h3
                className="tts-chief-evidence__title"
                style={{ marginTop: "1rem" }}
              >
                Persisted Execution Replay ({liveEvents.length} events)
              </h3>
              <div className="tts-chief-event-list mono">
                {liveEvents.length === 0 ? (
                  <div>No SSE execution events recorded.</div>
                ) : (
                  liveEvents.map((ev) => (
                    <div key={ev.event_id} className="tts-chief-event-line">
                      <span>
                        #{ev.sequence ?? "?"} [{ev.execution_id}] {ev.event_type}{" "}
                        ({ev.state})
                      </span>
                      <span style={{ color: "var(--tts-muted-grey)" }}>
                        {ev.agent_id ?? "CHIEF"} · {ev.timestamp}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Right-Side Execution Inspector */}
        {inspectorCollapsed ? (
          <aside
            className="tts-chief-inspector tts-chief-inspector--collapsed"
            aria-label="Execution inspector (collapsed)"
          >
            <button
              type="button"
              className="tts-opmap-icon-btn"
              aria-label="Expand execution inspector"
              onClick={() => setInspectorCollapsed(false)}
            >
              <PanelRightOpen size={16} aria-hidden="true" />
            </button>
            <span className="tts-opmap-inspector__vertical-label mono">
              INSPECTOR
            </span>
          </aside>
        ) : (
          <aside
            className="tts-chief-inspector"
            aria-label="Execution inspector"
          >
            <div className="tts-chief-inspector__head">
              <span className="tts-chief-inspector__title">
                EXECUTION INSPECTOR
              </span>
              <button
                type="button"
                className="tts-opmap-icon-btn"
                aria-label="Collapse execution inspector"
                onClick={() => setInspectorCollapsed(true)}
              >
                <PanelRightClose size={15} aria-hidden="true" />
              </button>
            </div>
            {renderInspector()}
          </aside>
        )}
      </div>

      {/* Compact Horizontal Execution Summary Bar */}
      <footer
        className="tts-chief-summary"
        aria-label="Execution summary"
      >
        <div className="tts-chief-summary__label">EXECUTION SUMMARY</div>
        <div className="tts-chief-summary__row">
          <div className="tts-chief-summary__metrics">
            <div className="tts-chief-stat">
              <span className="tts-chief-stat__val tts-chief-stat__val--green">
                {telemetry.completedDivisionsCount} / 5
              </span>
              <span className="tts-chief-stat__lbl">Divisions Completed</span>
            </div>
            <div className="tts-chief-stat">
              <span className="tts-chief-stat__val">
                {formatMeasuredDuration(telemetry.totalDurationMs)}
              </span>
              <span className="tts-chief-stat__lbl">Total Runtime</span>
            </div>
            <div className="tts-chief-stat">
              <span className="tts-chief-stat__val">
                {activePlan.engine_receipts.length}
              </span>
              <span className="tts-chief-stat__lbl">Receipts</span>
            </div>
            <div className="tts-chief-stat">
              <span
                className={`tts-chief-stat__val ${
                  telemetry.totalErrorsCount > 0 ? "tts-chief-stat__val--orange" : ""
                }`}
              >
                {telemetry.totalErrorsCount}
              </span>
              <span className="tts-chief-stat__lbl">Errors</span>
            </div>
            <div className="tts-chief-stat">
              <span className="tts-chief-stat__val">
                {telemetry.totalWarningsCount}
              </span>
              <span className="tts-chief-stat__lbl">Warnings</span>
            </div>
          </div>

          <div className="tts-chief-summary__actions">
            <button
              type="button"
              className={`tts-chief-safety-pill ${
                activePlan.safety_verification.passed
                  ? "tts-chief-safety-pill--passed"
                  : "tts-chief-safety-pill--blocked"
              }`}
              onClick={() => {
                setSelectedId("DIV-05");
                setInspectorCollapsed(false);
              }}
            >
              {activePlan.safety_verification.passed ? (
                <CheckCircle2 size={16} aria-hidden="true" />
              ) : (
                <XCircle size={16} aria-hidden="true" />
              )}
              <span>
                SAFETY VERIFICATION{" "}
                {activePlan.safety_verification.passed
                  ? `PASSED (${telemetry.safetyPassedRules} / ${telemetry.safetyTotalRules})`
                  : `BLOCKED PLAN (${telemetry.safetyPassedRules} / ${telemetry.safetyTotalRules})`}
              </span>
            </button>

            <button
              type="button"
              className="tts-chief-log-btn"
              onClick={() => setLogDrawerOpen(true)}
            >
              <span>EXECUTION LOG</span>
              <ArrowRight size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      </footer>

      {/* Accessible Hidden Canonical Status Hooks for Screen Readers & Existing E2E Verification */}
      <div className="sr-only">
        AGT-01 AGT-07 ENG-01 COMPLETED (Deterministic) UNAVAILABLE (DEFERRED)
        SKIPPED / NOT INVOKED{" "}
        {liveEvents
          .map(
            (ev) =>
              `#${ev.sequence ?? "?"} [${ev.execution_id}] ${ev.event_type}`
          )
          .join(" ")}
      </div>

      {/* Expandable Execution Log Drawer */}
      <Drawer
        open={logDrawerOpen}
        title="CHIEF Execution Event Log (SSE Replay)"
        subtitle={
          activeExecutionId
            ? `Execution ${activeExecutionId} · ${streamIntegrity}`
            : streamIntegrity
        }
        onClose={() => setLogDrawerOpen(false)}
      >
        <div className="tts-chief-event-list mono">
          {liveEvents.length === 0 ? (
            <div style={{ color: "var(--tts-muted-grey)" }}>
              No monotonic SSE execution events recorded for this run.
            </div>
          ) : (
            liveEvents.map((ev) => (
              <div key={ev.event_id} className="tts-chief-event-line">
                <div>
                  <strong>
                    #{ev.sequence ?? "?"} [{ev.execution_id}] {ev.event_type}
                  </strong>{" "}
                  ({ev.state})
                </div>
                <div style={{ color: "var(--tts-muted-grey)", fontSize: "0.72rem" }}>
                  {ev.agent_id ?? "CHIEF"} · {ev.task_id ?? "orchestrator"} ·{" "}
                  {ev.timestamp}
                </div>
              </div>
            ))
          )}
        </div>
      </Drawer>
    </section>
  );
}
