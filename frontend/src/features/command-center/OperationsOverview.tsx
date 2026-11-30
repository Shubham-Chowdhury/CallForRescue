import {
  Activity,
  AlertTriangle,
  Building2,
  CheckSquare,
  Route,
  Users,
} from "lucide-react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  OperationalEventRecord,
  ScenarioMetadata,
} from "../../types/contracts";

export interface OperationsOverviewProps {
  activePlan: EvacuationPlanResponse | null;
  scenarios: ScenarioMetadata[];
  dataset: DistrictMapDataset | null;
  operationalEvents?: OperationalEventRecord[];
  isMockMode: boolean;
}

/**
 * District Operations Overview (`Step 8` zero fixture contamination):
 * - In integrated mode (`isMockMode === false`, `dataset === null`), derives
 *   all KPIs exclusively from `activePlan` and marks non-contract metrics as N/A.
 * - In mock mode (`isMockMode === true`), combines `activePlan` with documented
 *   `SYNTHETIC_DISTRICT_MAP_FIXTURE`.
 */
export function OperationsOverview({
  activePlan,
  scenarios,
  dataset,
  operationalEvents = [],
  isMockMode,
}: OperationsOverviewProps) {
  const totalHouseholds =
    isMockMode && dataset
      ? dataset.zones
        .reduce((sum, zone) => sum + zone.estimated_households, 0)
        .toLocaleString()
      : "N/A (API contract)";

  const householdsRequiringAssistance =
    isMockMode && dataset
      ? String(
        dataset.households.filter(
          (hh) => hh.assistance_requirements.length > 0
        ).length
      )
      : "N/A (API contract)";

  const criticalRiskZones = activePlan
    ? activePlan.zone_tts_results.filter(
      (z) =>
        z.evacuation_status === "CRITICAL_DEFICIT" ||
        z.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
        z.evacuation_status === "TIGHT_MARGIN"
    ).length
    : isMockMode && dataset
      ? dataset.flood_risks.filter(
        (f) => f.severity === "EXTREME" || f.severity === "HIGH"
      ).length
      : 0;

  const shelterSummary = activePlan
    ? (() => {
      const reachableAllocs = activePlan.shelter_allocations.filter(
        (a) => a.shelter_id !== "NONE"
      );
      const capByShelter = new Map<string, number>();
      for (const a of reachableAllocs) {
        capByShelter.set(
          a.shelter_id,
          Math.max(capByShelter.get(a.shelter_id) ?? 0, a.shelter_available_capacity)
        );
      }
      const totalCap = Array.from(capByShelter.values()).reduce(
        (sum, c) => sum + c,
        0
      );
      const totalAssigned = reachableAllocs.reduce(
        (sum, a) => sum + a.assigned_population,
        0
      );
      const pct =
        totalCap > 0 ? Math.round((totalAssigned / totalCap) * 100) : 0;
      return `${capByShelter.size} allocated (${pct}% utilized)`;
    })()
    : isMockMode && dataset
      ? (() => {
        const humanShelters = dataset.shelters.filter(
          (s) => s.shelter_kind === "HUMAN"
        );
        const openShelters = humanShelters.filter(
          (s) => s.operational_status === "OPEN"
        ).length;
        return `${openShelters} / ${humanShelters.length} open (mock)`;
      })()
      : "0 (No plan run)";

  const roadClosures = activePlan
    ? new Set(
      activePlan.route_assessments.flatMap((r) => r.blocked_segments)
    ).size
    : isMockMode && dataset
      ? dataset.road_segments.filter(
        (seg) => seg.status === "CLOSED" || seg.status === "FLOODED"
      ).length
      : 0;

  const livestockSummary =
    isMockMode && dataset
      ? `${dataset.livestock_groups.reduce((sum, g) => sum + g.quantity, 0)} head`
      : "N/A (API contract)";

  const activeAgents = activePlan
    ? new Set([
      ...activePlan.agent_trace.map((entry) => entry.agent_id),
      ...activePlan.division_assessments
        .filter(
          (d) =>
            !d.warnings.some((w) => w.toUpperCase().includes("UNAVAILABLE")) &&
            !d.summary.toLowerCase().includes("unavailable")
        )
        .map((d) => d.lead_agent),
    ]).size
    : 0;

  const pendingApprovals =
    activePlan?.lifecycle_status === "PENDING_OFFICIAL_APPROVAL" ? 1 : 0;

  const activeScenarioTitle =
    scenarios.find((s) => s.scenario_id === activePlan?.scenario_id)?.title ??
    activePlan?.scenario_id ??
    "No active scenario run";

  return (
    <section
      className="tts-panel tts-stack"
      aria-label="District operations overview"
    >
      <div className="tts-panel__header">
        <div>
          <h2 className="tts-panel__title">
            <Activity size={18} aria-hidden="true" />
            District Operations Overview
          </h2>
          <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
            Active Scenario: <strong>{activeScenarioTitle}</strong> &middot;{" "}
            <span className="tts-badge tts-badge--info">
              {isMockMode ? "FIXTURE-DERIVED KPI" : "API-DERIVED KPI ONLY"}
            </span>
          </div>
        </div>
        {activePlan ? (
          activePlan.invalidated_at ? (
            <span className="tts-badge tts-badge--critical">
              INVALIDATED (WITHDRAWN)
            </span>
          ) : (
            <LifecycleStatusBadge status={activePlan.lifecycle_status} />
          )
        ) : (
          <span className="tts-badge tts-badge--neutral">
            AWAITING SCENARIO RUN
          </span>
        )}
      </div>

      <div className="tts-kpi-strip">
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <Users size={12} aria-hidden="true" /> Total Households
          </div>
          <div className="tts-kpi__value tabular">{totalHouseholds}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Assistance Flagged</div>
          <div className="tts-kpi__value tabular">
            {householdsRequiringAssistance}
          </div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <AlertTriangle size={12} aria-hidden="true" /> Tight / Critical Zones
          </div>
          <div className="tts-kpi__value tabular">{criticalRiskZones}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <Building2 size={12} aria-hidden="true" /> Shelters &amp; Allocation
          </div>
          <div className="tts-kpi__value tabular">{shelterSummary}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <Route size={12} aria-hidden="true" /> Blocked Segments Reported
          </div>
          <div className="tts-kpi__value tabular">{roadClosures}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Livestock Evacuation</div>
          <div className="tts-kpi__value tabular">{livestockSummary}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Active CHIEF Agents</div>
          <div className="tts-kpi__value tabular">{activeAgents} / 8</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <CheckSquare size={12} aria-hidden="true" /> Pending Approvals
          </div>
          <div className="tts-kpi__value tabular">{pendingApprovals}</div>
        </div>
      </div>

      {isMockMode && dataset ? (
        <div>
          <h3 style={{ margin: "0 0 0.45rem", fontSize: "0.9rem" }}>
            Synthetic Event Feed ({dataset.events.length})
          </h3>
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Category</th>
                  <th>Verification</th>
                  <th>Provenance</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {dataset.events.map((evt) => (
                  <tr key={evt.event_id}>
                    <td>
                      <strong>{evt.title}</strong>
                      <div
                        style={{
                          fontSize: "0.75rem",
                          color: "var(--tts-text-muted)",
                        }}
                      >
                        {evt.source}
                      </div>
                    </td>
                    <td className="mono">{evt.category}</td>
                    <td>
                      <span
                        className={`tts-badge ${evt.verification_state === "VERIFIED"
                          ? "tts-badge--verified"
                          : "tts-badge--warning"
                          }`}
                      >
                        {evt.verification_state}
                      </span>
                    </td>
                    <td className="mono">{evt.provenance}</td>
                    <td>{evt.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : operationalEvents.length > 0 ? (
        <div className="tts-stack" aria-label="Persisted operational events preview">
          <div className="tts-panel__header">
            <h3 className="tts-panel__title">Persisted Operational Events</h3>
            <span className="tts-pill tts-pill--info">
              {operationalEvents.length} recorded
            </span>
          </div>
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Event Type</th>
                  <th>Actor</th>
                  <th>Timestamp</th>
                </tr>
              </thead>
              <tbody>
                {operationalEvents.slice(0, 6).map((evt) => (
                  <tr key={evt.event_id}>
                    <td className="mono">{evt.event_type}</td>
                    <td className="mono">{evt.actor_id}</td>
                    <td className="mono">{evt.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <EmptyState
          title="No persisted emergency events yet"
          description="Integrated backend mode suppresses synthetic event fixtures. Launch a scenario, verify a field report, or approve a plan to inspect persisted operational events."
        />
      )}
    </section>
  );
}
