import { Calculator, Clock, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge, ZoneStatusBadge } from "../../components/StatusBadge";
import type {
  DerivedHouseholdPlanRow,
  DistrictMapDataset,
} from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";
import {
  evaluateZoneTimingSemantics,
  formatNullableMinutes,
} from "../../utils/timingSemantics";

export interface EvacuationViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  previousPlan?: EvacuationPlanResponse | null;
  isPlanExpired: boolean;
  isMockMode: boolean;
}

/**
 * Evacuation Management View (`PRD-301` + `Step 8` clean live separation).
 */
export function EvacuationView({
  dataset,
  activePlan,
  previousPlan = null,
  isPlanExpired,
  isMockMode,
}: EvacuationViewProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(null);

  const rows: DerivedHouseholdPlanRow[] = useMemo(() => {
    if (!isMockMode || !dataset) {
      return [];
    }
    return dataset.households.map((household) => {
      const tts = activePlan?.zone_tts_results.find(
        (item) => item.zone_id === household.zone_id
      );
      const route = activePlan?.route_assessments.find(
        (item) =>
          tts?.recommended_route_id !== null &&
          item.route_id === tts?.recommended_route_id &&
          item.zone_id === household.zone_id
      );
      const allocation = activePlan?.shelter_allocations.find(
        (item) =>
          item.zone_id === household.zone_id &&
          item.assigned_population > 0 &&
          (!route || item.shelter_id === route.destination_shelter_id)
      );

      let planState: DerivedHouseholdPlanRow["plan_state_label"] = "UNKNOWN";
      if (!activePlan || !tts) {
        planState = "UNKNOWN";
      } else if (isPlanExpired) {
        planState = "EXPIRED";
      } else if (activePlan.lifecycle_status === "SAFETY_CHECK_BLOCKED") {
        planState = "BLOCKED";
      } else if (
        tts.evacuation_feasible === false ||
        tts.safety_margin_minutes === null ||
        tts.time_to_safety_minutes === null ||
        tts.safety_margin_minutes < 0 ||
        tts.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
        route?.is_available === false
      ) {
        planState = "INFEASIBLE";
      } else if (activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION") {
        planState = "APPROVED";
      } else {
        planState = "PENDING_APPROVAL";
      }

      return {
        household,
        assigned_shelter_id:
          allocation?.shelter_id ?? route?.destination_shelter_id ?? null,
        route_id: route?.route_id ?? tts?.recommended_route_id ?? null,
        route_feasible: route ? route.is_available : null,
        estimated_travel_minutes:
          route && route.is_available && tts?.recommended_route_id
            ? route.estimated_transit_minutes
            : null,
        preparation_margin_minutes:
          tts && tts.recommended_route_id && tts.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED"
            ? tts.safety_margin_minutes
            : null,
        evacuation_status: tts ? tts.evacuation_status : "UNKNOWN",
        plan_state_label: planState,
        calculation_ref: tts?.calculation_ref ?? null,
      };
    });
  }, [dataset, isMockMode, activePlan, isPlanExpired]);

  const filteredRows = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return rows.filter((row) => {
      const matchesSearch =
        !q ||
        row.household.household_id.toLowerCase().includes(q) ||
        row.household.village_name.toLowerCase().includes(q) ||
        row.household.zone_id.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "ALL" || row.plan_state_label === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [rows, searchTerm, statusFilter]);

  const selectedReceipt = activePlan?.engine_receipts.find(
    (r) => r.engine_run_id === selectedReceiptId
  );

  const totalZones = activePlan?.zone_tts_results.length ?? 0;
  const feasibleZones =
    activePlan?.zone_tts_results.filter((z) => z.evacuation_feasible !== false)
      .length ?? 0;
  const receiptsCount = activePlan?.engine_receipts.length ?? 0;

  return (
    <div className="tts-stack">
      <div className="tts-page-hero">
        <div>
          <div className="tts-page-hero__eyebrow">
            COMMAND · DETERMINISTIC ENGINE RECEIPTS (ENG-01 .. ENG-04)
          </div>
          <h2 className="tts-page-hero__title">
            <Clock size={22} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: "0.45rem" }} />
            Time-to-Safety vs Time-to-Impact (`ENG-03`)
          </h2>
        </div>
        {activePlan ? (
          <LifecycleStatusBadge
            status={activePlan.lifecycle_status}
            invalidated={Boolean(activePlan.invalidated_at)}
          />
        ) : null}
      </div>

      {activePlan ? (
        <div className="tts-kpi-strip">
          <div className="tts-kpi-tile">
            <span className="tts-kpi-tile__val">{totalZones}</span>
            <span className="tts-kpi-tile__lbl">Assessed Zones</span>
          </div>
          <div className="tts-kpi-tile tts-kpi-tile--green">
            <span className="tts-kpi-tile__val">{feasibleZones}</span>
            <span className="tts-kpi-tile__lbl">Feasible Corridors</span>
          </div>
          <div
            className={`tts-kpi-tile ${
              totalZones - feasibleZones > 0 ? "tts-kpi-tile--orange" : ""
            }`}
          >
            <span className="tts-kpi-tile__val">{totalZones - feasibleZones}</span>
            <span className="tts-kpi-tile__lbl">Shelter-in-Place / SIP</span>
          </div>
          <div className="tts-kpi-tile">
            <span className="tts-kpi-tile__val">{receiptsCount}</span>
            <span className="tts-kpi-tile__lbl">Engine Receipts</span>
          </div>
        </div>
      ) : null}

      <section className="tts-panel tts-stack" aria-label="Time-to-Safety comparison">

        {!activePlan ? (
          <EmptyState
            title="No engine run loaded"
            description="Launch a scenario to inspect deterministic Time-to-Safety breakdowns and calculation receipts."
          />
        ) : (
          <div className="tts-stack">
            {activePlan.invalidated_at ? (
              <div className="tts-callout tts-callout--critical" role="alert">
                <strong>Plan WITHDRAWN ({activePlan.invalidated_at}):</strong>{" "}
                World state changed; recalculate scenario and obtain fresh official
                approval before acting on these timelines.
              </div>
            ) : null}
            {previousPlan &&
            previousPlan.scenario_id === activePlan.scenario_id &&
            previousPlan.plan_id !== activePlan.plan_id ? (
              <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
                <strong>
                  Recalculation Delta ({previousPlan.plan_id} &rarr;{" "}
                  {activePlan.plan_id}):
                </strong>{" "}
                Updated zone evacuation durations and rerouted corridors reflect
                new closures and shelter capacity constraints.
              </div>
            ) : null}
            {activePlan.zone_tts_results.map((zone) => {
              const timing = evaluateZoneTimingSemantics(
                zone,
                activePlan.route_assessments,
                activePlan.shelter_allocations,
                activePlan.division_assessments
              );
              const barValue =
                zone.time_to_safety_minutes ?? timing.preparationMinutes;
              const maxMin = Math.max(
                zone.time_to_impact_minutes,
                barValue,
                100
              );
              const ttsPct = Math.min(100, (barValue / maxMin) * 100);
              const impactPct = Math.min(
                100,
                (zone.time_to_impact_minutes / maxMin) * 100
              );
              return (
                <div
                  key={zone.zone_id}
                  style={{
                    padding: "0.7rem",
                    border: "1px solid var(--tts-border-subtle)",
                    borderRadius: "var(--tts-radius-sm)",
                    background: "var(--tts-bg-subtle)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: "0.5rem",
                      marginBottom: "0.4rem",
                    }}
                  >
                    <span>
                      <strong className="mono">{zone.zone_id}</strong> &middot;{" "}
                      <span className="tabular">
                        {timing.hasViableRoute ? "Margin: " : "Feasibility: "}
                        <strong>{timing.marginDisplayLabel}</strong>
                      </span>
                    </span>
                    <div
                      style={{
                        display: "flex",
                        gap: "0.45rem",
                        alignItems: "center",
                      }}
                    >
                      <ZoneStatusBadge status={zone.evacuation_status} />
                      <button
                        type="button"
                        className="tts-btn-secondary mono"
                        onClick={() => setSelectedReceiptId(zone.calculation_ref)}
                      >
                        <Calculator size={13} aria-hidden="true" />
                        {zone.calculation_ref}
                      </button>
                    </div>
                  </div>
                  {timing.infeasibilityReason ? (
                    <div
                      style={{
                        color: "var(--tts-critical)",
                        fontSize: "0.78rem",
                        marginBottom: "0.4rem",
                      }}
                    >
                      <strong>Infeasibility Reason:</strong>{" "}
                      {timing.infeasibilityReason}
                    </div>
                  ) : null}
                  <div
                    style={{
                      display: "grid",
                      gap: "0.3rem",
                      fontSize: "0.78rem",
                    }}
                  >
                    <div>
                      <span>
                        {timing.isTimingAvailable &&
                        zone.time_to_safety_minutes !== null ? (
                          <>
                            Full Evacuation Duration (
                            {formatNullableMinutes(zone.time_to_safety_minutes)} =
                            prep {timing.preparationMinutes.toFixed(1)}m [mob{" "}
                            {zone.mobilization_minutes} + clr{" "}
                            {zone.clearance_minutes} + buf{" "}
                            {zone.safety_buffer_minutes}] + transit{" "}
                            {formatNullableMinutes(zone.transit_minutes)})
                          </>
                        ) : (
                          <>
                            Preparation Baseline Only (
                            {timing.preparationMinutes.toFixed(1)}m = mob{" "}
                            {zone.mobilization_minutes} + clr{" "}
                            {zone.clearance_minutes} + buf{" "}
                            {zone.safety_buffer_minutes}; Route Transit:{" "}
                            {timing.transitLabel})
                          </>
                        )}
                      </span>
                      <div
                        style={{
                          height: "8px",
                          background: "#e2e8f0",
                          borderRadius: "4px",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${ttsPct}%`,
                            height: "100%",
                            background: timing.isInfeasible ? "#b91c1c" : "#1d4ed8",
                          }}
                        />
                      </div>
                    </div>
                    <div>
                      <span>T_impact ({zone.time_to_impact_minutes}m)</span>
                      <div
                        style={{
                          height: "8px",
                          background: "#e2e8f0",
                          borderRadius: "4px",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${impactPct}%`,
                            height: "100%",
                            background: "#b45309",
                          }}
                        />
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {selectedReceipt ? (
              <div
                className="tts-callout"
                role="region"
                aria-label="Calculation receipt inspector"
              >
                <strong>
                  Calculation Receipt Inspector &mdash;{" "}
                  <span className="mono">{selectedReceipt.engine_run_id}</span>
                </strong>
                <div
                  className="mono"
                  style={{ fontSize: "0.8rem", marginTop: "0.3rem" }}
                >
                  Engine: {selectedReceipt.engine_id} (v
                  {selectedReceipt.engine_version}) &middot; Deterministic:{" "}
                  {String(selectedReceipt.deterministic)} &middot; Computed:{" "}
                  {selectedReceipt.computed_at} &middot; Input Digest:{" "}
                  {selectedReceipt.input_digest}
                </div>
              </div>
            ) : null}
          </div>
        )}
      </section>

      <section
        className="tts-panel tts-stack"
        aria-label="Household evacuation registry"
      >
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">Household Evacuation Registry</h2>
          <span
            className={`tts-badge ${
              isMockMode ? "tts-badge--warning" : "tts-badge--info"
            }`}
          >
            {isMockMode
              ? "SYNTHETIC DIRECTORY + ENGINE LINEAGE"
              : "INTEGRATED MODE — ZONE-LEVEL ONLY"}
          </span>
        </div>

        {!isMockMode || !dataset ? (
          <EmptyState
            title="Household-level registry unavailable in integrated backend"
            description="The current /api/v1 contract emits zone-level deterministic results (`zone_tts_results`, `route_assessments`, `shelter_allocations`). Synthetic household fixtures are excluded in integrated mode."
          />
        ) : (
          <>
            <div className="tts-form-row">
              <div className="tts-form-group">
                <label className="tts-label" htmlFor="hh-search-input">
                  <Search size={13} aria-hidden="true" /> Search Household or
                  Village
                </label>
                <input
                  id="hh-search-input"
                  className="tts-input"
                  type="search"
                  placeholder="HH-BAY-101, Sonapur Char..."
                  value={searchTerm}
                  onChange={(event) => setSearchTerm(event.target.value)}
                />
              </div>

              <div className="tts-form-group">
                <label className="tts-label" htmlFor="hh-status-filter">
                  Plan Feasibility / State Filter
                </label>
                <select
                  id="hh-status-filter"
                  className="tts-select"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  <option value="ALL">All States</option>
                  <option value="PENDING_APPROVAL">Pending Approval</option>
                  <option value="APPROVED">Approved</option>
                  <option value="BLOCKED">Safety Blocked</option>
                  <option value="INFEASIBLE">Infeasible</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="UNKNOWN">Unknown</option>
                </select>
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <EmptyState
                title="No matching households"
                description="Adjust your search query or state filter to view registered households."
              />
            ) : (
              <div className="tts-table-wrap">
                <table className="tts-table">
                  <thead>
                    <tr>
                      <th>Household</th>
                      <th>Village / Zone</th>
                      <th>Size</th>
                      <th>Assistance</th>
                      <th>Shelter</th>
                      <th>Route / Transit</th>
                      <th>Prep Margin</th>
                      <th>State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((row) => (
                      <tr key={row.household.household_id}>
                        <td className="mono">{row.household.household_id}</td>
                        <td>
                          {row.household.village_name}
                          <div className="mono" style={{ fontSize: "0.74rem" }}>
                            {row.household.zone_id}
                          </div>
                        </td>
                        <td className="tabular">{row.household.member_count}</td>
                        <td>
                          {row.household.assistance_requirements.length > 0
                            ? row.household.assistance_requirements.join(", ")
                            : "None"}
                        </td>
                        <td className="mono">
                          {row.assigned_shelter_id ?? "UNASSIGNED"}
                        </td>
                        <td className="tabular">
                          {row.route_id ? (
                            <>
                              <span className="mono">{row.route_id}</span> (
                              {row.route_feasible ? "OPEN" : "BLOCKED"},{" "}
                              {row.estimated_travel_minutes !== null
                                ? `${row.estimated_travel_minutes}m`
                                : "Transit Unavailable"}
                              )
                            </>
                          ) : row.plan_state_label === "INFEASIBLE" ? (
                            "Route Transit Unavailable (Shelter-in-Place)"
                          ) : (
                            "UNKNOWN"
                          )}
                        </td>
                        <td className="tabular">
                          {row.preparation_margin_minutes !== null
                            ? `${row.preparation_margin_minutes.toFixed(1)} min`
                            : row.plan_state_label === "INFEASIBLE"
                              ? "Infeasible"
                              : "UNKNOWN"}
                        </td>
                        <td>
                          <span
                            className={`tts-badge ${
                              row.plan_state_label === "APPROVED"
                                ? "tts-badge--verified"
                                : row.plan_state_label === "PENDING_APPROVAL"
                                ? "tts-badge--warning"
                                : row.plan_state_label === "UNKNOWN"
                                ? "tts-badge--neutral"
                                : "tts-badge--critical"
                            }`}
                          >
                            {row.plan_state_label}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
