import {
  AlertTriangle,
  Compass,
  Layers,
  MapPin,
  RotateCcw,
  Search,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useMemo, useState } from "react";
import { ZoneStatusBadge } from "../../components/StatusBadge";
import type {
  DistrictMapDataset,
  HouseholdRegistryEntry,
  LonLat,
  MapLayerId,
  ShelterDirectoryEntry,
} from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";

const LAYER_LABELS: { id: MapLayerId; label: string }[] = [
  { id: "district_boundary", label: "District Boundary" },
  { id: "village_boundaries", label: "Village Zones" },
  { id: "rivers", label: "River Network" },
  { id: "flood_risks", label: "Flood-Risk Polygons" },
  { id: "road_network", label: "Road Network" },
  { id: "road_closures", label: "Verified Closures" },
  { id: "proposed_routes", label: "Proposed Routes" },
  { id: "approved_routes", label: "Approved Routes" },
  { id: "human_shelters", label: "Human Shelters" },
  { id: "livestock_shelters", label: "Livestock Shelters" },
  { id: "households", label: "Households" },
  { id: "field_incidents", label: "Field Incidents" },
];

const ALL_LAYERS_ON: Record<MapLayerId, boolean> = {
  district_boundary: true,
  village_boundaries: true,
  rivers: true,
  flood_risks: true,
  households: true,
  human_shelters: true,
  livestock_shelters: true,
  road_network: true,
  road_closures: true,
  proposed_routes: true,
  approved_routes: true,
  field_incidents: true,
};

type SelectedFeature =
  | { kind: "shelter"; shelter: ShelterDirectoryEntry }
  | { kind: "household"; household: HouseholdRegistryEntry }
  | { kind: "zone"; zoneId: string }
  | { kind: "segment"; segmentId: string }
  | null;

const VIEW_WIDTH = 760;
const VIEW_HEIGHT = 460;
const BOUNDS = { minLon: 91.61, maxLon: 91.89, minLat: 26.07, maxLat: 26.27 };

function projectPoint([lon, lat]: LonLat): [number, number] {
  const x =
    ((lon - BOUNDS.minLon) / (BOUNDS.maxLon - BOUNDS.minLon)) * (VIEW_WIDTH - 40) +
    20;
  const y =
    VIEW_HEIGHT -
    20 -
    ((lat - BOUNDS.minLat) / (BOUNDS.maxLat - BOUNDS.minLat)) * (VIEW_HEIGHT - 40);
  return [Number(x.toFixed(1)), Number(y.toFixed(1))];
}

function toPointsString(coords: LonLat[]): string {
  return coords.map((pt) => projectPoint(pt).join(",")).join(" ");
}

export interface OperationalMapProps {
  dataset: DistrictMapDataset;
  activePlan: EvacuationPlanResponse | null;
}

/**
 * Interactive GeoJSON Operational Map (`PRD-301`).
 * Structured behind `MapViewport` coordinates so MapLibre GL JS swaps in cleanly
 * once `HO-PRD-002` manifest approval is granted.
 */
export function OperationalMap({ dataset, activePlan }: OperationalMapProps) {
  const [visibleLayers, setVisibleLayers] =
    useState<Record<MapLayerId, boolean>>(ALL_LAYERS_ON);
  const [zoom, setZoom] = useState<number>(1);
  const [timelineMinute, setTimelineMinute] = useState<number>(60);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selected, setSelected] = useState<SelectedFeature>(null);

  const isPlanApproved =
    activePlan?.lifecycle_status === "APPROVED_FOR_PUBLICATION";

  const zoneTtsById = useMemo(() => {
    const map = new Map(
      (activePlan?.zone_tts_results ?? []).map((item) => [item.zone_id, item])
    );
    return map;
  }, [activePlan]);

  const activeFloods = useMemo(
    () =>
      dataset.flood_risks.filter(
        (poly) => poly.onset_minute <= timelineMinute
      ),
    [dataset.flood_risks, timelineMinute]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingRoutes = useMemo(() => {
    if (!activePlan) {
      return [];
    }
    return activePlan.route_assessments.map((route) => {
      const segments = route.segment_ids
        .map((segId) =>
          dataset.road_segments.find((seg) => seg.segment_id === segId)
        )
        .filter((seg): seg is NonNullable<typeof seg> => Boolean(seg));
      return { route, segments };
    });
  }, [activePlan, dataset.road_segments]);

  const toggleLayer = (layerId: MapLayerId) => {
    setVisibleLayers((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  };

  const viewBoxWidth = VIEW_WIDTH / zoom;
  const viewBoxHeight = VIEW_HEIGHT / zoom;
  const viewBoxX = (VIEW_WIDTH - viewBoxWidth) / 2;
  const viewBoxY = (VIEW_HEIGHT - viewBoxHeight) / 2;

  return (
    <div className="tts-panel tts-stack" aria-label="Operational geospatial map">
      <div className="tts-panel__header">
        <div>
          <h2 className="tts-panel__title">
            <Compass size={18} aria-hidden="true" />
            District Operational Map
          </h2>
          <div style={{ fontSize: "0.78rem", color: "var(--tts-text-muted)" }}>
            <span className="tts-badge tts-badge--warning">
              SYNTHETIC MAP FIXTURE ({dataset.dataset_id})
            </span>{" "}
            <span>
              GeoJSON Vector Viewport &middot; MapLibre GL upgrade queued (`HO-PRD-002`)
            </span>
          </div>
        </div>

        <div className="tts-topbar__controls">
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Zoom in map"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))}
          >
            <ZoomIn size={14} aria-hidden="true" />
            Zoom +
          </button>
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Zoom out map"
            onClick={() => setZoom((z) => Math.max(0.8, Number((z - 0.25).toFixed(2))))}
          >
            <ZoomOut size={14} aria-hidden="true" />
            Zoom -
          </button>
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Reset map view"
            onClick={() => {
              setZoom(1);
              setSelected(null);
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </button>
        </div>
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(210px, 250px) minmax(0, 1fr) minmax(240px, 290px)",
          gap: "1rem",
          alignItems: "start",
        }}
      >
        {/* Left Controls: Search, Timeline, Layers */}
        <div className="tts-stack">
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="map-feature-search">
              <Search size={13} aria-hidden="true" /> Search Zone / Shelter / Household
            </label>
            <input
              id="map-feature-search"
              className="tts-input"
              type="search"
              placeholder="e.g. ZONE-PORT-02, SHLT-NORTH-01"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
          </div>

          <div className="tts-form-group">
            <label className="tts-label" htmlFor="map-timeline-slider">
              Scenario Forecast Timeline: <strong>T+{timelineMinute} min</strong>
            </label>
            <input
              id="map-timeline-slider"
              type="range"
              min={0}
              max={120}
              step={15}
              value={timelineMinute}
              onChange={(event) => setTimelineMinute(Number(event.target.value))}
            />
            <span style={{ fontSize: "0.75rem", color: "var(--tts-text-muted)" }}>
              Active predicted flood polygons: {activeFloods.length}
            </span>
          </div>

          <div>
            <div
              className="tts-label"
              style={{ display: "flex", alignItems: "center", gap: "0.35rem", marginBottom: "0.4rem" }}
            >
              <Layers size={14} aria-hidden="true" /> Map Layers (12)
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.25rem" }}>
              {LAYER_LABELS.map((layer) => (
                <label
                  key={layer.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "0.45rem",
                    fontSize: "0.8rem",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={visibleLayers[layer.id]}
                    onChange={() => toggleLayer(layer.id)}
                  />
                  <span>{layer.label}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        {/* Center GeoJSON Map Canvas + Legend */}
        <div className="tts-stack">
          <div
            style={{
              border: "1px solid var(--tts-border-strong)",
              borderRadius: "var(--tts-radius-sm)",
              background: "#e2e8f0",
              overflow: "hidden",
            }}
          >
            <svg
              role="img"
              aria-label="Interactive Bay Harbor District GeoJSON evacuation map"
              viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
              style={{ width: "100%", height: "auto", display: "block" }}
            >
              {/* District Boundary */}
              {visibleLayers.district_boundary ? (
                <polygon
                  points={toPointsString(dataset.district_boundary)}
                  fill="#f8fafc"
                  stroke="#475569"
                  strokeWidth={2}
                  strokeDasharray="6 4"
                />
              ) : null}

              {/* Village Zones */}
              {visibleLayers.village_boundaries
                ? dataset.zones.map((zone) => {
                    const isMatch =
                      normalizedQuery.length > 0 &&
                      (zone.zone_id.toLowerCase().includes(normalizedQuery) ||
                        zone.village_name.toLowerCase().includes(normalizedQuery));
                    const [cx, cy] = projectPoint(zone.centroid);
                    return (
                      <g
                        key={zone.zone_id}
                        onClick={() => setSelected({ kind: "zone", zoneId: zone.zone_id })}
                        style={{ cursor: "pointer" }}
                      >
                        <polygon
                          points={toPointsString(zone.polygon)}
                          fill={isMatch ? "rgba(29, 78, 216, 0.16)" : "rgba(148, 163, 184, 0.12)"}
                          stroke={isMatch ? "#1d4ed8" : "#64748b"}
                          strokeWidth={isMatch ? 2.5 : 1.2}
                        />
                        <text
                          x={cx}
                          y={cy - 10}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="700"
                          fill="#0f172a"
                        >
                          {zone.zone_id} ({zone.village_name})
                        </text>
                      </g>
                    );
                  })
                : null}

              {/* Predicted Flood Risk Polygons */}
              {visibleLayers.flood_risks
                ? activeFloods.map((poly) => (
                    <polygon
                      key={poly.risk_id}
                      points={toPointsString(poly.polygon)}
                      fill={
                        poly.severity === "EXTREME"
                          ? "rgba(185, 28, 28, 0.25)"
                          : poly.severity === "HIGH"
                          ? "rgba(217, 119, 6, 0.22)"
                          : "rgba(245, 158, 11, 0.14)"
                      }
                      stroke={poly.severity === "EXTREME" ? "#b91c1c" : "#b45309"}
                      strokeWidth={1.5}
                      strokeDasharray="3 3"
                    />
                  ))
                : null}

              {/* Rivers */}
              {visibleLayers.rivers
                ? dataset.rivers.map((river) => (
                    <polyline
                      key={river.river_id}
                      points={toPointsString(river.coordinates)}
                      fill="none"
                      stroke="#0284c7"
                      strokeWidth={5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      opacity={0.7}
                    />
                  ))
                : null}

              {/* Road Network & Closures */}
              {dataset.road_segments.map((seg) => {
                const isClosed = seg.status === "CLOSED" || seg.status === "FLOODED";
                if (isClosed && !visibleLayers.road_closures) return null;
                if (!isClosed && !visibleLayers.road_network) return null;
                return (
                  <polyline
                    key={seg.segment_id}
                    points={toPointsString(seg.coordinates)}
                    fill="none"
                    stroke={
                      isClosed
                        ? "#b91c1c"
                        : seg.status === "CONGESTED"
                        ? "#b45309"
                        : "#475569"
                    }
                    strokeWidth={isClosed ? 4 : 3}
                    strokeDasharray={isClosed ? "6 4" : undefined}
                    onClick={() =>
                      setSelected({ kind: "segment", segmentId: seg.segment_id })
                    }
                    style={{ cursor: "pointer" }}
                  />
                );
              })}

              {/* Proposed vs Approved Evacuation Routes (never green) */}
              {matchingRoutes.map(({ route, segments }) => {
                const showLayer = isPlanApproved
                  ? visibleLayers.approved_routes
                  : visibleLayers.proposed_routes;
                if (!showLayer) return null;
                return segments.map((seg) => (
                  <polyline
                    key={`${route.route_id}-${seg.segment_id}`}
                    points={toPointsString(seg.coordinates)}
                    fill="none"
                    stroke={
                      !route.is_available
                        ? "#b91c1c"
                        : isPlanApproved
                        ? "#0f766e"
                        : "#1d4ed8"
                    }
                    strokeWidth={5}
                    strokeDasharray={isPlanApproved ? undefined : "8 4"}
                    opacity={0.9}
                  />
                ));
              })}

              {/* Households */}
              {visibleLayers.households
                ? dataset.households.map((hh) => {
                    const [x, y] = projectPoint(hh.coordinates);
                    const isMatch =
                      normalizedQuery.length > 0 &&
                      hh.household_id.toLowerCase().includes(normalizedQuery);
                    return (
                      <circle
                        key={hh.household_id}
                        cx={x}
                        cy={y}
                        r={isMatch ? 7 : 5}
                        fill={
                          hh.assistance_requirements.length > 0
                            ? "#b45309"
                            : "#334155"
                        }
                        stroke="#ffffff"
                        strokeWidth={1.5}
                        onClick={() =>
                          setSelected({ kind: "household", household: hh })
                        }
                        style={{ cursor: "pointer" }}
                      >
                        <title>
                          {`${hh.household_id} (${hh.village_name})`}
                        </title>
                      </circle>
                    );
                  })
                : null}

              {/* Human & Livestock Shelters */}
              {dataset.shelters.map((shelter) => {
                if (
                  shelter.shelter_kind === "HUMAN" &&
                  !visibleLayers.human_shelters
                ) {
                  return null;
                }
                if (
                  shelter.shelter_kind === "LIVESTOCK" &&
                  !visibleLayers.livestock_shelters
                ) {
                  return null;
                }
                const [x, y] = projectPoint(shelter.coordinates);
                return (
                  <g
                    key={shelter.shelter_id}
                    onClick={() => setSelected({ kind: "shelter", shelter })}
                    style={{ cursor: "pointer" }}
                  >
                    <rect
                      x={x - 8}
                      y={y - 8}
                      width={16}
                      height={16}
                      rx={3}
                      fill={
                        shelter.shelter_kind === "HUMAN" ? "#0f766e" : "#7c2d12"
                      }
                      stroke="#ffffff"
                      strokeWidth={2}
                    />
                    <text
                      x={x}
                      y={y - 12}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="#0f172a"
                    >
                      {shelter.shelter_id}
                    </text>
                  </g>
                );
              })}

              {/* Field Incidents */}
              {visibleLayers.field_incidents
                ? dataset.field_incidents.map((inc) => {
                    const [x, y] = projectPoint(inc.coordinates);
                    return (
                      <polygon
                        key={inc.incident_id}
                        points={`${x},${y - 8} ${x + 7},${y + 6} ${x - 7},${y + 6}`}
                        fill={
                          inc.verification_state === "VERIFIED"
                            ? "#b91c1c"
                            : "#d97706"
                        }
                        stroke="#ffffff"
                        strokeWidth={1.5}
                      >
                      <title>
                        {`${inc.incident_id}: ${inc.title} (${inc.verification_state})`}
                      </title>
                      </polygon>
                    );
                  })
                : null}
            </svg>
          </div>

          <div
            className="tts-callout"
            style={{ display: "flex", flexWrap: "wrap", gap: "0.65rem", fontSize: "0.78rem" }}
          >
            <span>
              <strong style={{ color: "#0f766e" }}>■</strong> Human Shelter (Observed)
            </span>
            <span>
              <strong style={{ color: "#7c2d12" }}>■</strong> Livestock Shelter (Simulated)
            </span>
            <span>
              <strong style={{ color: "#1d4ed8" }}>---</strong> Proposed Route (Pending)
            </span>
            <span>
              <strong style={{ color: "#0f766e" }}>━━</strong> Approved Route (Teal, Never Green)
            </span>
            <span>
              <strong style={{ color: "#b91c1c" }}>---</strong> Closed / Flooded Road
            </span>
            <span>
              <strong style={{ color: "#b45309" }}>●</strong> Assistance Household
            </span>
            <span>
              <strong style={{ color: "#b91c1c" }}>▲</strong> Verified Incident
            </span>
          </div>
        </div>

        {/* Right Detail Drawer */}
        <aside className="tts-panel tts-stack" aria-label="Selected map feature details">
          <div className="tts-panel__header">
            <h3 className="tts-panel__title" style={{ fontSize: "0.94rem" }}>
              <MapPin size={16} aria-hidden="true" />
              Feature Inspector
            </h3>
          </div>

          {!selected ? (
            <p style={{ fontSize: "0.84rem", color: "var(--tts-text-muted)", margin: 0 }}>
              Click any zone, shelter, household marker, or road segment on the
              map to inspect provenance, capacity, and Time-to-Safety details.
            </p>
          ) : null}

          {selected?.kind === "shelter" ? (
            <div className="tts-stack">
              <div className="mono" style={{ fontWeight: 700 }}>
                {selected.shelter.shelter_id}
              </div>
              <div>{selected.shelter.name}</div>
              <div className="tts-badge tts-badge--neutral">
                Provenance: {selected.shelter.provenance}
              </div>
              <div className="tabular" style={{ fontSize: "0.84rem" }}>
                Total: {selected.shelter.total_capacity} &middot; Occupied:{" "}
                {selected.shelter.occupied_capacity} &middot; Reserved:{" "}
                {selected.shelter.reserved_capacity} &middot; Remaining:{" "}
                <strong>
                  {Math.max(
                    0,
                    selected.shelter.total_capacity -
                      selected.shelter.occupied_capacity -
                      selected.shelter.reserved_capacity
                  )}
                </strong>
              </div>
              <div style={{ fontSize: "0.82rem" }}>
                Medical: {selected.shelter.has_medical_support ? "Yes" : "No"} &middot;{" "}
                Backup Power: {selected.shelter.has_backup_power ? "Yes" : "No"}
              </div>
              <div style={{ fontSize: "0.82rem" }}>
                Accessibility: {selected.shelter.accessibility_features.join(", ")}
              </div>
            </div>
          ) : null}

          {selected?.kind === "household" ? (
            <div className="tts-stack">
              <div className="mono" style={{ fontWeight: 700 }}>
                {selected.household.household_id}
              </div>
              <div>
                {selected.household.head_alias} &middot;{" "}
                {selected.household.village_name}
              </div>
              <div className="tts-badge tts-badge--neutral">
                Provenance: {selected.household.provenance}
              </div>
              <div style={{ fontSize: "0.84rem" }}>
                Members: {selected.household.member_count} &middot; Livestock:{" "}
                {selected.household.livestock_count}
              </div>
              <div style={{ fontSize: "0.84rem" }}>
                Assistance:{" "}
                {selected.household.assistance_requirements.length > 0
                  ? selected.household.assistance_requirements.join(", ")
                  : "Standard evacuation"}
              </div>
              {zoneTtsById.get(selected.household.zone_id) ? (
                <ZoneStatusBadge
                  status={
                    zoneTtsById.get(selected.household.zone_id)!.evacuation_status
                  }
                />
              ) : (
                <span className="tts-badge tts-badge--neutral">
                  Plan status: UNKNOWN (Run scenario)
                </span>
              )}
            </div>
          ) : null}

          {selected?.kind === "zone" ? (
            <div className="tts-stack">
              <div className="mono" style={{ fontWeight: 700 }}>
                {selected.zoneId}
              </div>
              {(() => {
                const tts = zoneTtsById.get(selected.zoneId);
                if (!tts) {
                  return (
                    <div className="tts-callout">
                      No active scenario TTS result for {selected.zoneId}. Launch
                      a scenario to inspect margins.
                    </div>
                  );
                }
                return (
                  <div className="tts-stack" style={{ fontSize: "0.84rem" }}>
                    <ZoneStatusBadge status={tts.evacuation_status} />
                    <div className="tabular">
                      T_safety: {tts.time_to_safety_minutes} min &middot; T_impact:{" "}
                      {tts.time_to_impact_minutes} min &middot; Margin:{" "}
                      <strong>{tts.safety_margin_minutes} min</strong>
                    </div>
                    <div className="mono">ref: {tts.calculation_ref}</div>
                  </div>
                );
              })()}
            </div>
          ) : null}

          {selected?.kind === "segment" ? (
            <div className="tts-stack">
              <div className="mono" style={{ fontWeight: 700 }}>
                {selected.segmentId}
              </div>
              {(() => {
                const seg = dataset.road_segments.find(
                  (item) => item.segment_id === selected.segmentId
                );
                if (!seg) return null;
                return (
                  <>
                    <div>{seg.name}</div>
                    <span
                      className={`tts-badge ${
                        seg.status === "CLOSED" || seg.status === "FLOODED"
                          ? "tts-badge--critical"
                          : seg.status === "CONGESTED"
                          ? "tts-badge--warning"
                          : "tts-badge--verified"
                      }`}
                    >
                      <AlertTriangle size={12} aria-hidden="true" />
                      {seg.status} ({seg.provenance})
                    </span>
                    <div style={{ fontSize: "0.82rem" }}>
                      {seg.from_label} &rarr; {seg.to_label}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : null}
        </aside>
      </div>
    </div>
  );
}
