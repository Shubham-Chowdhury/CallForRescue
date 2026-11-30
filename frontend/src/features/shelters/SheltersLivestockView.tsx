import { AlertTriangle, Building2, PawPrint } from "lucide-react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";

export interface SheltersLivestockViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  isMockMode: boolean;
}

/**
 * Shelter & Livestock Management views (`PRD-301` + `Step 8` zero fixture contamination).
 */
export function SheltersLivestockView({
  dataset,
  activePlan,
  isMockMode,
}: SheltersLivestockViewProps) {
  const totalAssigned =
    activePlan?.shelter_allocations.reduce(
      (sum, a) => sum + a.assigned_population,
      0
    ) ?? 0;
  const totalOverflow =
    activePlan?.shelter_allocations.reduce(
      (sum, a) => sum + a.unassigned_overflow,
      0
    ) ?? 0;

  return (
    <div className="tts-stack">
      <div className="tts-page-hero">
        <div>
          <div className="tts-page-hero__eyebrow">
            COMMAND · CAPACITY ALLOCATIONS &amp; DEFERRED DIV-03
          </div>
          <h2 className="tts-page-hero__title">
            <Building2 size={22} aria-hidden="true" style={{ verticalAlign: "-3px", marginRight: "0.45rem" }} />
            Shelter Management (ENG-04 Capacity Allocations)
          </h2>
        </div>
        <div style={{ display: "flex", gap: "0.45rem", flexWrap: "wrap", alignItems: "center" }}>
          {activePlan ? (
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={Boolean(activePlan.invalidated_at)}
            />
          ) : null}
          <span className="tts-badge tts-badge--info">
            {isMockMode ? "MOCK DIRECTORY + ENG-04" : "API ALLOCATIONS ONLY"}
          </span>
        </div>
      </div>

      {activePlan ? (
        <div className="tts-kpi-strip">
          <div className="tts-kpi-tile tts-kpi-tile--green">
            <span className="tts-kpi-tile__val">{totalAssigned.toLocaleString()}</span>
            <span className="tts-kpi-tile__lbl">Assigned Residents</span>
          </div>
          <div className={`tts-kpi-tile ${totalOverflow > 0 ? "tts-kpi-tile--orange" : ""}`}>
            <span className="tts-kpi-tile__val">{totalOverflow.toLocaleString()}</span>
            <span className="tts-kpi-tile__lbl">Unassigned Overflow</span>
          </div>
          <div className="tts-kpi-tile">
            <span className="tts-kpi-tile__val">
              {(totalAssigned + totalOverflow).toLocaleString()}
            </span>
            <span className="tts-kpi-tile__lbl">Conserved Population</span>
          </div>
        </div>
      ) : null}

      <section className="tts-panel tts-stack" aria-label="Shelter capacity directory">

        {activePlan?.invalidated_at ? (
          <div className="tts-callout tts-callout--critical" role="alert">
            <strong>Plan WITHDRAWN ({activePlan.invalidated_at}):</strong>{" "}
            Shelter assignments from this invalidated plan must not be used until
            recalculated.
          </div>
        ) : null}

        {!isMockMode || !dataset ? (
          !activePlan ? (
            <EmptyState
              title="No shelter allocations loaded"
              description="Launch a scenario in integrated mode to view deterministic ENG-04 shelter capacity allocations."
            />
          ) : (
            <div className="tts-table-wrap">
              <table className="tts-table">
                <thead>
                  <tr>
                    <th>Shelter ID</th>
                    <th>Zone</th>
                    <th>Assigned / Available Capacity</th>
                    <th>Utilization</th>
                    <th>Overflow</th>
                    <th>Calculation Ref</th>
                  </tr>
                </thead>
                <tbody>
                  {activePlan.shelter_allocations.map((alloc) => (
                    <tr key={`${alloc.shelter_id}-${alloc.zone_id}`}>
                      <td className="mono">{alloc.shelter_id}</td>
                      <td className="mono">{alloc.zone_id}</td>
                      <td className="tabular">
                        {alloc.assigned_population} /{" "}
                        {alloc.shelter_available_capacity}
                      </td>
                      <td className="tabular">
                        {Math.round(alloc.utilization_ratio * 100)}%
                      </td>
                      <td className="tabular">
                        {alloc.unassigned_overflow > 0 ? (
                          <span className="tts-badge tts-badge--critical">
                            {alloc.unassigned_overflow} unassigned
                          </span>
                        ) : (
                          "0"
                        )}
                      </td>
                      <td className="mono">{alloc.calculation_ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : (
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Shelter</th>
                  <th>Type</th>
                  <th>Capacity Breakdown</th>
                  <th>Facilities</th>
                  <th>Exposure / Status</th>
                </tr>
              </thead>
              <tbody>
                {dataset.shelters.map((shelter) => {
                  const allocation = activePlan?.shelter_allocations.find(
                    (a) => a.shelter_id === shelter.shelter_id
                  );
                  const reserved = allocation
                    ? allocation.assigned_population
                    : shelter.reserved_capacity;
                  const remaining = Math.max(
                    0,
                    shelter.total_capacity - shelter.occupied_capacity - reserved
                  );
                  const usedPct = Math.min(
                    100,
                    Math.round(
                      ((shelter.occupied_capacity + reserved) /
                        Math.max(1, shelter.total_capacity)) *
                        100
                    )
                  );

                  return (
                    <tr key={shelter.shelter_id}>
                      <td>
                        <strong className="mono">{shelter.shelter_id}</strong>
                        <div>{shelter.name}</div>
                      </td>
                      <td>
                        <span className="tts-badge tts-badge--neutral">
                          {shelter.shelter_kind}
                        </span>
                      </td>
                      <td className="tabular">
                        <div>
                          Total: {shelter.total_capacity} &middot; Occupied:{" "}
                          {shelter.occupied_capacity} &middot; Reserved:{" "}
                          {reserved} &middot; Remaining:{" "}
                          <strong>{remaining}</strong>
                        </div>
                        <div
                          style={{
                            height: "8px",
                            background: "#e2e8f0",
                            borderRadius: "4px",
                            marginTop: "0.3rem",
                            overflow: "hidden",
                          }}
                        >
                          <div
                            style={{
                              width: `${usedPct}%`,
                              height: "100%",
                              background: usedPct >= 95 ? "#b91c1c" : "#0f766e",
                            }}
                          />
                        </div>
                        {allocation && allocation.unassigned_overflow > 0 ? (
                          <div
                            style={{
                              color: "var(--tts-critical)",
                              fontSize: "0.78rem",
                            }}
                          >
                            Overflow deficit: {allocation.unassigned_overflow}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <div>
                          Medical: {shelter.has_medical_support ? "Yes" : "No"}{" "}
                          &middot; Backup Power:{" "}
                          {shelter.has_backup_power ? "Yes" : "No"}
                        </div>
                        <div
                          style={{
                            fontSize: "0.78rem",
                            color: "var(--tts-text-muted)",
                          }}
                        >
                          {shelter.accessibility_features.join(", ")}
                        </div>
                      </td>
                      <td>
                        <span className="tts-badge tts-badge--verified">
                          {shelter.operational_status}
                        </span>{" "}
                        <span className="tts-badge tts-badge--neutral">
                          Exposure: {shelter.environmental_exposure}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section
        className="tts-panel tts-stack"
        aria-label="Livestock evacuation management"
      >
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <PawPrint size={18} aria-hidden="true" />
            Livestock Evacuation &amp; Resource Conflicts
          </h2>
          <span
            className={`tts-badge ${
              isMockMode ? "tts-badge--warning" : "tts-badge--neutral"
            }`}
          >
            {isMockMode ? "SYNTHETIC FIXTURE" : "UNAVAILABLE IN API CONTRACT"}
          </span>
        </div>

        {!isMockMode || !dataset ? (
          <EmptyState
            title="Livestock group telemetry unavailable in current API contract"
            description="Synthetic livestock groups are disabled in integrated mode until Developer B/A expose structured livestock endpoints."
          />
        ) : (
          <div className="tts-table-wrap">
            <table className="tts-table">
              <thead>
                <tr>
                  <th>Group</th>
                  <th>Animal / Qty</th>
                  <th>Assigned Shelter &amp; Route</th>
                  <th>Transport</th>
                  <th>Fodder / Water</th>
                  <th>Conflict / Status</th>
                </tr>
              </thead>
              <tbody>
                {dataset.livestock_groups.map((group) => (
                  <tr key={group.group_id}>
                    <td className="mono">
                      {group.group_id}
                      <div style={{ fontSize: "0.75rem" }}>{group.zone_id}</div>
                    </td>
                    <td className="tabular">
                      {group.animal_type} ({group.quantity})
                    </td>
                    <td className="mono">
                      {group.assigned_shelter_id ?? "UNRESOLVED"}
                      <div style={{ fontSize: "0.75rem" }}>
                        Route: {group.compatible_route_id ?? "NONE"}
                      </div>
                    </td>
                    <td>{group.transport_required}</td>
                    <td>
                      Fodder: <strong>{group.fodder_status}</strong> &middot;
                      Water: <strong>{group.water_status}</strong>
                    </td>
                    <td>
                      {group.conflict_note ? (
                        <span className="tts-badge tts-badge--critical">
                          <AlertTriangle size={12} aria-hidden="true" />
                          {group.conflict_note}
                        </span>
                      ) : (
                        <span className="tts-badge tts-badge--verified">
                          NO RESOURCE CONFLICT
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
