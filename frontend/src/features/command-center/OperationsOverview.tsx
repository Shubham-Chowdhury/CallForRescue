import { Activity, AlertTriangle, Building2, CheckSquare, Route, Users } from "lucide-react";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse, ScenarioMetadata } from "../../types/contracts";

export interface OperationsOverviewProps {
  activePlan: EvacuationPlanResponse | null;
  scenarios: ScenarioMetadata[];
  dataset: DistrictMapDataset;
  isMockMode: boolean;
}

/**
 * District Operations Overview computing KPI summaries strictly from active
 * API/fixture payloads and documented synthetic directory data (never hardcoded metrics).
 */
export function OperationsOverview({
  activePlan,
  scenarios,
  dataset,
  isMockMode,
}: OperationsOverviewProps) {
  const totalHouseholds = dataset.zones.reduce(
    (sum, zone) => sum + zone.estimated_households,
    0
  );
  const householdsRequiringAssistance = dataset.households.filter(
    (hh) => hh.assistance_requirements.length > 0
  ).length;

  const criticalRiskZones = activePlan
    ? activePlan.zone_tts_results.filter(
        (z) =>
          z.evacuation_status === "CRITICAL_DEFICIT" ||
          z.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
          z.evacuation_status === "TIGHT_MARGIN"
      ).length
    : dataset.flood_risks.filter((f) => f.severity === "EXTREME" || f.severity === "HIGH").length;

  const humanShelters = dataset.shelters.filter((s) => s.shelter_kind === "HUMAN");
  const openShelters = humanShelters.filter((s) => s.operational_status === "OPEN").length;
  const totalHumanCap = humanShelters.reduce((sum, s) => sum + s.total_capacity, 0);
  const totalHumanUsed = humanShelters.reduce(
    (sum, s) => sum + s.occupied_capacity + s.reserved_capacity,
    0
  );
  const occupancyPct =
    totalHumanCap > 0 ? Math.round((totalHumanUsed / totalHumanCap) * 100) : 0;

  const roadClosures = dataset.road_segments.filter(
    (seg) => seg.status === "CLOSED" || seg.status === "FLOODED"
  ).length;

  const livestockTotal = dataset.livestock_groups.reduce(
    (sum, group) => sum + group.quantity,
    0
  );

  const activeAgents = activePlan
    ? new Set(activePlan.agent_trace.map((entry) => entry.agent_id)).size
    : 0;

  const pendingApprovals =
    activePlan?.lifecycle_status === "PENDING_OFFICIAL_APPROVAL" ? 1 : 0;

  const activeScenarioTitle =
    scenarios.find((s) => s.scenario_id === activePlan?.scenario_id)?.title ??
    activePlan?.scenario_id ??
    "No active scenario run";

  return (
    <section className="tts-panel tts-stack" aria-label="District operations overview">
      <div className="tts-panel__header">
        <div>
          <h2 className="tts-panel__title">
            <Activity size={18} aria-hidden="true" />
            District Operations Overview
          </h2>
          <div style={{ fontSize: "0.8rem", color: "var(--tts-text-muted)" }}>
            Active Scenario: <strong>{activeScenarioTitle}</strong> &middot;{" "}
            <span className="tts-badge tts-badge--info">
              {isMockMode ? "FIXTURE-DERIVED KPI" : "API-DERIVED KPI"}
            </span>
          </div>
        </div>
        {activePlan ? (
          <LifecycleStatusBadge status={activePlan.lifecycle_status} />
        ) : (
          <span className="tts-badge tts-badge--neutral">AWAITING SCENARIO RUN</span>
        )}
      </div>

      <div className="tts-kpi-strip">
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <Users size={12} aria-hidden="true" /> Total Households (Est.)
          </div>
          <div className="tts-kpi__value tabular">{totalHouseholds.toLocaleString()}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Assistance Flagged (Sample)</div>
          <div className="tts-kpi__value tabular">{householdsRequiringAssistance}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <AlertTriangle size={12} aria-hidden="true" /> Tight / Critical Zones
          </div>
          <div className="tts-kpi__value tabular">{criticalRiskZones}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <Building2 size={12} aria-hidden="true" /> Human Shelters Open
          </div>
          <div className="tts-kpi__value tabular">
            {openShelters} / {humanShelters.length} ({occupancyPct}% used)
          </div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">
            <Route size={12} aria-hidden="true" /> Road Closures
          </div>
          <div className="tts-kpi__value tabular">{roadClosures}</div>
        </div>
        <div className="tts-kpi">
          <div className="tts-kpi__label">Livestock Requiring Evac</div>
          <div className="tts-kpi__value tabular">{livestockTotal} head</div>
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

      <div>
        <h3 style={{ margin: "0 0 0.45rem", fontSize: "0.9rem" }}>
          Recent Emergency Events ({dataset.events.length})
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
                    <div style={{ fontSize: "0.75rem", color: "var(--tts-text-muted)" }}>
                      {evt.source}
                    </div>
                  </td>
                  <td className="mono">{evt.category}</td>
                  <td>
                    <span
                      className={`tts-badge ${
                        evt.verification_state === "VERIFIED"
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
    </section>
  );
}
