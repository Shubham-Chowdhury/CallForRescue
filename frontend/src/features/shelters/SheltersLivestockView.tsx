import { AlertTriangle, Building2, PawPrint } from "lucide-react";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";

export interface SheltersLivestockViewProps {
  dataset: DistrictMapDataset;
  activePlan: EvacuationPlanResponse | null;
}

/**
 * Shelter & Livestock Management views (`PRD-301`).
 * Displays authoritative capacity bounds (`ENG-04`), accessibility/medical readiness,
 * livestock transport & fodder/water status, and shared arterial conflict notices.
 */
export function SheltersLivestockView({
  dataset,
  activePlan,
}: SheltersLivestockViewProps) {
  return (
    <div className="tts-stack">
      <section className="tts-panel tts-stack" aria-label="Shelter capacity directory">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <Building2 size={18} aria-hidden="true" />
            Shelter Management (Human &amp; Livestock)
          </h2>
          <span className="tts-badge tts-badge--info">
            READ-ONLY UNTIL BACKEND UPDATE API
          </span>
        </div>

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
                        {shelter.occupied_capacity} &middot; Reserved: {reserved}{" "}
                        &middot; Remaining: <strong>{remaining}</strong>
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
                        <div style={{ color: "var(--tts-critical)", fontSize: "0.78rem" }}>
                          Overflow deficit: {allocation.unassigned_overflow}
                        </div>
                      ) : null}
                    </td>
                    <td>
                      <div>
                        Medical: {shelter.has_medical_support ? "Yes" : "No"} &middot;
                        Backup Power: {shelter.has_backup_power ? "Yes" : "No"}
                      </div>
                      <div style={{ fontSize: "0.78rem", color: "var(--tts-text-muted)" }}>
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
      </section>

      <section className="tts-panel tts-stack" aria-label="Livestock evacuation management">
        <div className="tts-panel__header">
          <h2 className="tts-panel__title">
            <PawPrint size={18} aria-hidden="true" />
            Livestock Evacuation &amp; Resource Conflicts
          </h2>
          <span className="tts-badge tts-badge--warning">SYNTHETIC FIXTURE</span>
        </div>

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
                    Fodder: <strong>{group.fodder_status}</strong> &middot; Water:{" "}
                    <strong>{group.water_status}</strong>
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
      </section>
    </div>
  );
}
