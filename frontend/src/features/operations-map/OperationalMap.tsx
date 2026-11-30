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
import { useCallback, useEffect, useMemo, useState } from "react";
import { LifecycleStatusBadge, ZoneStatusBadge } from "../../components/StatusBadge";
import {
  getScenarioTopology,
  resolveRoutePolyline,
  type ScenarioNodeCoordinate,
  type ScenarioRoadSegmentEdge,
  type ScenarioShelterNode,
} from "../../fixtures/scenarioTopologies";
import {
  isWebGLSupported,
  MapLibreVectorCanvas,
  type GeoJsonFeatureCollection,
} from "./MapLibreVectorCanvas";
import type {
  CriticalInfrastructureMarker,
  DistrictMapDataset,
  HouseholdRegistryEntry,
  LonLat,
  MapLayerId,
  ShelterDirectoryEntry,
} from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";
import { evaluateZoneTimingSemantics } from "../../utils/timingSemantics";

const LAYER_LABELS: { id: MapLayerId; label: string }[] = [
  { id: "district_boundary", label: "Geographic Boundaries" },
  { id: "village_boundaries", label: "Villages" },
  { id: "households", label: "Household Locations" },
  { id: "road_network", label: "Road Network" },
  { id: "road_closures", label: "Blocked Roads" },
  { id: "flood_risks", label: "Flood Exposure" },
  { id: "human_shelters", label: "Human Shelters" },
  { id: "livestock_shelters", label: "Livestock Shelters" },
  { id: "primary_routes", label: "Primary Evacuation Routes" },
  { id: "fallback_routes", label: "Fallback Routes" },
  { id: "critical_infrastructure", label: "Critical Infrastructure" },
  { id: "field_incidents", label: "Field Observations" },
];

const ALL_LAYERS_ON: Record<MapLayerId, boolean> = {
  district_boundary: true,
  village_boundaries: true,
  flood_risks: true,
  households: true,
  human_shelters: true,
  livestock_shelters: true,
  road_network: true,
  road_closures: true,
  primary_routes: true,
  fallback_routes: true,
  critical_infrastructure: true,
  field_incidents: true,
};

type SelectedFeature =
  | { kind: "shelter"; shelter: ShelterDirectoryEntry }
  | { kind: "scenario_shelter"; shelter: ScenarioShelterNode }
  | { kind: "scenario_junction"; node: ScenarioNodeCoordinate }
  | { kind: "household"; household: HouseholdRegistryEntry }
  | { kind: "infra"; infra: CriticalInfrastructureMarker }
  | { kind: "zone"; zoneId: string }
  | { kind: "segment"; segmentId: string }
  | { kind: "scenario_segment"; segment: ScenarioRoadSegmentEdge; isBlocked: boolean }
  | null;

const VIEW_WIDTH = 760;
const VIEW_HEIGHT = 460;
const BOUNDS = { minLon: 91.61, maxLon: 91.89, minLat: 26.07, maxLat: 26.27 };

interface MapBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

function projectPoint([lon, lat]: LonLat, bounds: MapBounds = BOUNDS): [number, number] {
  const lonSpan = Math.max(bounds.maxLon - bounds.minLon, 0.01);
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, 0.01);
  const x = ((lon - bounds.minLon) / lonSpan) * (VIEW_WIDTH - 60) + 30;
  const y = VIEW_HEIGHT - 30 - ((lat - bounds.minLat) / latSpan) * (VIEW_HEIGHT - 60);
  return [Number(x.toFixed(1)), Number(y.toFixed(1))];
}

function toPointsString(coords: LonLat[], bounds: MapBounds = BOUNDS): string {
  return coords.map((pt) => projectPoint(pt, bounds).join(",")).join(" ");
}

export interface OperationalMapProps {
  dataset: DistrictMapDataset;
  activePlan: EvacuationPlanResponse | null;
  scheduledClosures?: Record<string, number>;
  isMockMode: boolean;
}

/**
 * Interactive GeoJSON Operational Map (`PRD-301` / Step 4).
 * - Offline-compatible GeoJSON SVG schematic renderer ready for MapLibre GL JS
 *   upgrade once `HO-PRD-002` manifest approval lands.
 * - Strictly isolates synthetic map coordinates from live backend execution:
 *   when `isMockMode === false` and live backend provides no GeoJSON geometry,
 *   layers are explicitly reported as `UNAVAILABLE` rather than mixing synthetic geometry.
 */
export function OperationalMap({
  dataset,
  activePlan,
  scheduledClosures = {},
  isMockMode,
}: OperationalMapProps) {
  const [visibleLayers, setVisibleLayers] =
    useState<Record<MapLayerId, boolean>>(ALL_LAYERS_ON);
  const [zoom, setZoom] = useState<number>(1);
  const [timelineMinute, setTimelineMinute] = useState<number>(60);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selected, setSelected] = useState<SelectedFeature>(null);
  const [rendererMode, setRendererMode] = useState<"maplibre" | "schematic">(
    () => (isWebGLSupported() ? "maplibre" : "schematic")
  );
  const handleWebGLUnsupported = useCallback(() => {
    setRendererMode("schematic");
  }, []);

  const scenarioTopology = useMemo(
    () => (!isMockMode ? getScenarioTopology(activePlan?.scenario_id) : null),
    [isMockMode, activePlan?.scenario_id]
  );
  const hasScenarioTopology = !isMockMode && scenarioTopology !== null;
  const canRenderSyntheticGeometry = isMockMode;

  const blockedSegmentsInPlan = useMemo(
    () =>
      new Set(
        (activePlan?.route_assessments ?? []).flatMap((r) => r.blocked_segments)
      ),
    [activePlan]
  );

  const zoneTtsById = useMemo(
    () =>
      new Map(
        (activePlan?.zone_tts_results ?? []).map((item) => [item.zone_id, item])
      ),
    [activePlan]
  );

  const recommendedRouteIds = useMemo(() => {
    const validRoutes = new Set(
      (activePlan?.route_assessments ?? [])
        .filter((r) => r.is_available && r.blocked_segments.length === 0)
        .map((r) => r.route_id)
    );
    return new Set(
      (activePlan?.zone_tts_results ?? [])
        .filter(
          (z) =>
            z.evacuation_feasible !== false &&
            z.safety_margin_minutes !== null &&
            z.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED" &&
            z.safety_margin_minutes >= 0 &&
            z.recommended_route_id !== null &&
            validRoutes.has(z.recommended_route_id)
        )
        .map((z) => z.recommended_route_id)
        .filter((id): id is string => Boolean(id))
    );
  }, [activePlan]);

  const maxTimelineMinute = useMemo(() => {
    const horizons = [
      ...(activePlan?.hazard_impacts.map((h) => h.time_to_impact_minutes) ?? []),
      ...(scenarioTopology?.hazard_timeline.map(
        (h) => h.projected_arrival_minutes
      ) ?? []),
      ...dataset.flood_risks.map((f) => f.onset_minute),
      120,
    ];
    const maxVal = Math.max(...horizons);
    return Math.max(120, Math.ceil(maxVal / 30) * 30);
  }, [activePlan, scenarioTopology, dataset.flood_risks]);

  useEffect(() => {
    if (!activePlan || activePlan.hazard_impacts.length === 0) return;
    const minArrival = Math.min(
      ...activePlan.hazard_impacts.map((h) => h.time_to_impact_minutes)
    );
    const suggestedHorizon = Math.min(
      maxTimelineMinute,
      Math.max(60, Math.ceil(minArrival / 15) * 15)
    );
    setTimelineMinute(suggestedHorizon);
  }, [activePlan, maxTimelineMinute]);

  const activeFloods = useMemo(
    () =>
      dataset.flood_risks.filter(
        (poly) => poly.onset_minute <= timelineMinute
      ),
    [dataset.flood_risks, timelineMinute]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingRoutes = useMemo(() => {
    if (!activePlan) return [];
    return activePlan.route_assessments.map((route) => {
      const segments = route.segment_ids
        .map((segId) =>
          dataset.road_segments.find((seg) => seg.segment_id === segId)
        )
        .filter((seg): seg is NonNullable<typeof seg> => Boolean(seg));
      const isPrimary = recommendedRouteIds.has(route.route_id);
      return { route, segments, isPrimary };
    });
  }, [activePlan, dataset.road_segments, recommendedRouteIds]);

  const scenarioGeoJson = useMemo(() => {
    if (!scenarioTopology) return null;
    const zonesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: visibleLayers.village_boundaries
        ? scenarioTopology.zones.map((z) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: z.centroid },
            properties: {
              id: z.zone_id,
              name: z.name,
              highlighted:
                normalizedQuery.length > 0 &&
                (z.zone_id.toLowerCase().includes(normalizedQuery) ||
                  z.name.toLowerCase().includes(normalizedQuery)),
            },
          }))
        : [],
    };
    const junctionsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: visibleLayers.road_network
        ? scenarioTopology.nodes
            .filter((n) => n.node_type === "junction")
            .map((j) => ({
              type: "Feature",
              geometry: {
                type: "Point",
                coordinates: [j.location.lon, j.location.lat],
              },
              properties: {
                id: j.node_id,
                highlighted:
                  normalizedQuery.length > 0 &&
                  j.node_id.toLowerCase().includes(normalizedQuery),
              },
            }))
        : [],
    };
    const roadsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: scenarioTopology.road_segments
        .filter((s) => {
          const isBlocked =
            s.status === "CLOSED" ||
            s.status === "FLOODED" ||
            blockedSegmentsInPlan.has(s.segment_id);
          return isBlocked ? visibleLayers.road_closures : visibleLayers.road_network;
        })
        .map((s) => ({
          type: "Feature",
          geometry: { type: "LineString", coordinates: s.exact_coordinates },
          properties: {
            id: s.segment_id,
            congested: s.status === "CONGESTED",
            blocked:
              s.status === "CLOSED" ||
              s.status === "FLOODED" ||
              blockedSegmentsInPlan.has(s.segment_id),
            scheduled: typeof scheduledClosures[s.segment_id] === "number",
          },
        })),
    };
    const routesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: (activePlan?.route_assessments ?? [])
        .map((r) => {
          const isPrimary = recommendedRouteIds.has(r.route_id);
          if (isPrimary && !visibleLayers.primary_routes) return null;
          if (!isPrimary && !visibleLayers.fallback_routes) return null;
          const coordinates = resolveRoutePolyline(
            scenarioTopology,
            r.segment_ids,
            r.zone_id,
            r.destination_shelter_id
          );
          if (coordinates.length < 2) return null;
          return {
            type: "Feature" as const,
            geometry: {
              type: "LineString" as const,
              coordinates,
            },
            properties: {
              id: r.route_id,
              primary: isPrimary,
              available: r.is_available,
            },
          };
        })
        .filter((f): f is NonNullable<typeof f> => Boolean(f)),
    };
    const liveHorizons = (activePlan?.hazard_impacts ?? []).map((h) => {
      const spec = scenarioTopology.hazard_timeline.find(
        (ht) => ht.zone_id === h.zone_id
      );
      return {
        zone_id: h.zone_id,
        projected_arrival_minutes: h.time_to_impact_minutes,
        severity: h.impact_level.toUpperCase(),
        coordinates: spec
          ? [spec.center.lon, spec.center.lat]
          : scenarioTopology.zones.find((z) => z.zone_id === h.zone_id)?.centroid,
      };
    });
    const hazardsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: visibleLayers.flood_risks
        ? liveHorizons
            .filter((h) => h.projected_arrival_minutes <= timelineMinute && h.coordinates)
            .map((h) => {
              const territory = scenarioTopology.zone_territories?.[h.zone_id];
              return territory
                ? {
                    type: "Feature" as const,
                    geometry: { type: "Polygon" as const, coordinates: territory },
                    properties: {
                      id: h.zone_id,
                      highRisk: h.severity === "CRITICAL" || h.severity === "HIGH",
                      severity: h.severity,
                      visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
                      validated_inundation_model: false,
                    },
                  }
                : {
                    type: "Feature" as const,
                    geometry: { type: "Point" as const, coordinates: h.coordinates! },
                    properties: {
                      id: h.zone_id,
                      highRisk: h.severity === "CRITICAL" || h.severity === "HIGH",
                      severity: h.severity,
                      visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
                      validated_inundation_model: false,
                    },
                  };
            })
        : [],
    };
    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: visibleLayers.human_shelters
        ? scenarioTopology.shelters.map((s) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: s.coordinates },
            properties: {
              id: s.shelter_id,
              shelter_kind: "HUMAN",
              highlighted:
                normalizedQuery.length > 0 &&
                (s.shelter_id.toLowerCase().includes(normalizedQuery) ||
                  s.name.toLowerCase().includes(normalizedQuery)),
            },
          }))
        : [],
    };
    return {
      bounds: scenarioTopology.bounds,
      zonesGeoJson,
      junctionsGeoJson,
      roadsGeoJson,
      routesGeoJson,
      hazardsGeoJson,
      sheltersGeoJson,
    };
  }, [
    scenarioTopology,
    visibleLayers,
    blockedSegmentsInPlan,
    activePlan,
    recommendedRouteIds,
    timelineMinute,
    normalizedQuery,
  ]);

  const syntheticGeoJson = useMemo(() => {
    const zonesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: [
        ...(visibleLayers.district_boundary
          ? [
              {
                type: "Feature" as const,
                geometry: {
                  type: "Polygon" as const,
                  coordinates: [[...dataset.district_boundary, dataset.district_boundary[0]]],
                },
                properties: { id: dataset.dataset_id },
              },
            ]
          : []),
        ...(visibleLayers.village_boundaries
          ? dataset.zones.flatMap((z) => {
              const highlighted =
                normalizedQuery.length > 0 &&
                (z.zone_id.toLowerCase().includes(normalizedQuery) ||
                  z.village_name.toLowerCase().includes(normalizedQuery));
              return [
                {
                  type: "Feature" as const,
                  geometry: {
                    type: "Polygon" as const,
                    coordinates: [[...z.polygon, z.polygon[0]]],
                  },
                  properties: { id: z.zone_id, name: z.village_name, highlighted },
                },
                {
                  type: "Feature" as const,
                  geometry: {
                    type: "Point" as const,
                    coordinates: z.centroid,
                  },
                  properties: { id: z.zone_id, name: z.village_name, highlighted },
                },
              ];
            })
          : []),
      ],
    };
    const hazardsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: visibleLayers.flood_risks
        ? activeFloods.map((f) => ({
            type: "Feature" as const,
            geometry: {
              type: "Polygon" as const,
              coordinates: [[...f.polygon, f.polygon[0]]],
            },
            properties: { id: f.risk_id, severity: f.severity },
          }))
        : [],
    };
    const roadsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.road_segments
        .filter((s) => {
          const isBlocked = s.status === "CLOSED" || s.status === "FLOODED";
          return isBlocked ? visibleLayers.road_closures : visibleLayers.road_network;
        })
        .map((s) => ({
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: s.coordinates },
          properties: {
            id: s.segment_id,
            blocked: s.status === "CLOSED" || s.status === "FLOODED",
          },
        })),
    };
    const routesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: matchingRoutes.flatMap(({ route, segments, isPrimary }) => {
        if (isPrimary && !visibleLayers.primary_routes) return [];
        if (!isPrimary && !visibleLayers.fallback_routes) return [];
        return segments.map((s) => ({
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: s.coordinates },
          properties: {
            id: route.route_id,
            primary: isPrimary,
            available: route.is_available,
          },
        }));
      }),
    };
    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.shelters
        .filter((s) =>
          s.shelter_kind === "HUMAN"
            ? visibleLayers.human_shelters
            : visibleLayers.livestock_shelters
        )
        .map((s) => ({
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: s.coordinates },
          properties: { id: s.shelter_id, shelter_kind: s.shelter_kind },
        })),
    };
    return {
      bounds: BOUNDS,
      zonesGeoJson,
      roadsGeoJson,
      routesGeoJson,
      hazardsGeoJson,
      sheltersGeoJson,
    };
  }, [dataset, visibleLayers, activeFloods, matchingRoutes, normalizedQuery]);

  const handleMapLibreSelectFeature = useCallback(
    (
      kind: "zone" | "shelter" | "road" | "junction",
      id: string,
      blocked?: boolean
    ) => {
      if (kind === "zone") {
        setSelected({ kind: "zone", zoneId: id });
        return;
      }
      if (kind === "junction" && scenarioTopology) {
        const jct = scenarioTopology.nodes.find((n) => n.node_id === id);
        if (jct) {
          setSelected({ kind: "scenario_junction", node: jct });
        }
        return;
      }
      if (kind === "shelter") {
        if (scenarioTopology) {
          const match = scenarioTopology.shelters.find((s) => s.shelter_id === id);
          if (match) {
            setSelected({ kind: "scenario_shelter", shelter: match });
            return;
          }
        }
        const mockShelter = dataset.shelters.find((s) => s.shelter_id === id);
        if (mockShelter) {
          setSelected({ kind: "shelter", shelter: mockShelter });
        }
        return;
      }
      if (kind === "road") {
        if (scenarioTopology) {
          const seg = scenarioTopology.road_segments.find(
            (s) => s.segment_id === id
          );
          if (seg) {
            setSelected({
              kind: "scenario_segment",
              segment: seg,
              isBlocked: Boolean(blocked),
            });
            return;
          }
        }
        setSelected({ kind: "segment", segmentId: id });
      }
    },
    [scenarioTopology, dataset.shelters]
  );

  const toggleLayer = (layerId: MapLayerId) => {
    setVisibleLayers((prev) => ({ ...prev, [layerId]: !prev[layerId] }));
  };

  const handleKeyActivate = (
    event: React.KeyboardEvent,
    feature: SelectedFeature
  ) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      setSelected(feature);
    }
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
            {canRenderSyntheticGeometry ? (
              <span className="tts-badge tts-badge--warning">
                SYNTHETIC GEOJSON SCHEMATIC ({dataset.dataset_id})
              </span>
            ) : hasScenarioTopology && scenarioTopology ? (
              <span className="tts-badge tts-badge--info">
                SCENARIO-CONSISTENT TOPOLOGY ({scenarioTopology.scenario_id} &middot;{" "}
                {scenarioTopology.region_name})
              </span>
            ) : (
              <span className="tts-badge tts-badge--critical">
                GEOGRAPHIC LAYERS UNAVAILABLE IN LIVE BACKEND
              </span>
            )}{" "}
            <span>
              {rendererMode === "maplibre"
                ? "MapLibre GL Vector Active (Offline Style)"
                : "Offline SVG Schematic Fallback Active"}
            </span>
          </div>
        </div>

        <div className="tts-topbar__controls">
          {activePlan?.invalidated_at ? (
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={true}
            />
          ) : null}
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Toggle map renderer"
            onClick={() =>
              setRendererMode((m) => (m === "maplibre" ? "schematic" : "maplibre"))
            }
          >
            {rendererMode === "maplibre"
              ? "Switch to SVG Schematic"
              : "Switch to MapLibre GL"}
          </button>
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Zoom in map"
            onClick={() =>
              setZoom((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))
            }
          >
            <ZoomIn size={14} aria-hidden="true" />
            Zoom +
          </button>
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Zoom out map"
            onClick={() =>
              setZoom((z) => Math.max(0.8, Number((z - 0.25).toFixed(2))))
            }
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

      {!canRenderSyntheticGeometry && !hasScenarioTopology ? (
        <div className="tts-callout tts-callout--critical" role="alert">
          <strong>Live Mode Geographic Isolation:</strong> The connected
          backend API currently returns zone, route, and shelter identifiers
          without GeoJSON geometry. Synthetic map coordinates are intentionally
          withheld so unrelated geometry is never combined with live engine
          results. All 12 geographic map layers are{" "}
          <strong>UNAVAILABLE</strong> until a scenario-consistent topology or
          backend GeoJSON endpoint matches the active scenario.
        </div>
      ) : hasScenarioTopology && scenarioTopology ? (
        <div className="tts-stack">
          <div className="tts-callout" style={{ fontSize: "0.82rem" }}>
            <strong>Scenario-Consistent Synthetic Topology ({scenarioTopology.data_provenance}):</strong>{" "}
            All zone, junction (
            <span className="mono">
              {scenarioTopology.nodes
                .filter((n) => n.node_type === "junction")
                .map((n) => n.node_id)
                .join(", ")}
            </span>
            ), and shelter nodes plus complete LineString road geometries are loaded for{" "}
            <span className="mono">{scenarioTopology.scenario_id}</span> (
            <span className="mono">{scenarioTopology.region_name}</span>).{" "}
            <span>{scenarioTopology.disclaimer}</span>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns:
                "minmax(200px, 240px) minmax(0, 1fr) minmax(240px, 290px)",
              gap: "1rem",
              alignItems: "start",
            }}
          >
            <div className="tts-stack">
              <div className="tts-form-group">
                <label className="tts-label" htmlFor="map-feature-search">
                  <Search size={13} aria-hidden="true" /> Search Scenario Nodes
                </label>
                <input
                  id="map-feature-search"
                  className="tts-input"
                  type="search"
                  placeholder="ZONE-COASTAL-01, SHLT..."
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                />
              </div>

              <div className="tts-form-group">
                <label className="tts-label" htmlFor="map-timeline-slider">
                  Hazard Arrival Horizon: <strong>T+{timelineMinute} min</strong>
                </label>
                <input
                  id="map-timeline-slider"
                  type="range"
                  min={0}
                  max={maxTimelineMinute}
                  step={15}
                  value={timelineMinute}
                  onChange={(event) =>
                    setTimelineMinute(Number(event.target.value))
                  }
                />
              </div>

              <div className="tts-stack" style={{ fontSize: "0.78rem" }}>
                {(
                  [
                    "village_boundaries",
                    "flood_risks",
                    "road_network",
                    "road_closures",
                    "human_shelters",
                    "primary_routes",
                    "fallback_routes",
                  ] as MapLayerId[]
                ).map((layerId) => {
                  const spec = LAYER_LABELS.find((l) => l.id === layerId)!;
                  return (
                    <label
                      key={layerId}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "0.45rem",
                        cursor: "pointer",
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={visibleLayers[layerId]}
                        onChange={() => toggleLayer(layerId)}
                      />
                      <span>{spec.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="tts-stack">
              {rendererMode === "maplibre" && scenarioGeoJson ? (
                <MapLibreVectorCanvas
                  bounds={scenarioGeoJson.bounds}
                  zonesGeoJson={scenarioGeoJson.zonesGeoJson}
                  junctionsGeoJson={scenarioGeoJson.junctionsGeoJson}
                  roadsGeoJson={scenarioGeoJson.roadsGeoJson}
                  routesGeoJson={scenarioGeoJson.routesGeoJson}
                  hazardsGeoJson={scenarioGeoJson.hazardsGeoJson}
                  sheltersGeoJson={scenarioGeoJson.sheltersGeoJson}
                  contextGeoJson={scenarioTopology.context_geojson}
                  zoomScale={zoom}
                  onWebGLUnsupported={handleWebGLUnsupported}
                  onSelectFeature={handleMapLibreSelectFeature}
                  ariaLabel={`Scenario-consistent MapLibre vector map for ${scenarioTopology.scenario_id}`}
                />
              ) : (
                <div
                  style={{
                    border: "1px solid var(--tts-border-strong)",
                    borderRadius: "var(--tts-radius-sm)",
                    background: "#f1f5f9",
                    overflow: "hidden",
                  }}
                >
                  <svg
                    role="img"
                    aria-label={`Scenario-consistent map for ${scenarioTopology.scenario_id}`}
                    viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
                    style={{ width: "100%", height: "auto", display: "block" }}
                  >
                  {/* Exact coordinate road segments */}
                  {scenarioTopology.road_segments.map((seg) => {
                    if (!seg.exact_coordinates) return null;
                    const isBlocked =
                      seg.status === "CLOSED" ||
                      seg.status === "FLOODED" ||
                      blockedSegmentsInPlan.has(seg.segment_id);
                    if (isBlocked && !visibleLayers.road_closures) return null;
                    if (!isBlocked && !visibleLayers.road_network) return null;
                    return (
                      <polyline
                        key={seg.segment_id}
                        role="button"
                        tabIndex={0}
                        aria-label={`Inspect road ${seg.segment_id} (${seg.from_node} to ${seg.to_node})`}
                        points={toPointsString(
                          seg.exact_coordinates,
                          scenarioTopology.bounds
                        )}
                        fill="none"
                        stroke={
                          isBlocked
                            ? "#b91c1c"
                            : seg.status === "CONGESTED"
                            ? "#b45309"
                            : "#475569"
                        }
                        strokeWidth={isBlocked ? 5 : 3.5}
                        strokeDasharray={isBlocked ? "6 4" : undefined}
                        onClick={() =>
                          setSelected({
                            kind: "scenario_segment",
                            segment: seg,
                            isBlocked,
                          })
                        }
                        onKeyDown={(e) =>
                          handleKeyActivate(e, {
                            kind: "scenario_segment",
                            segment: seg,
                            isBlocked,
                          })
                        }
                        style={{ cursor: "pointer" }}
                      />
                    );
                  })}

                  {/* Recommended & alternative route paths stitched through intermediate junctions */}
                  {(activePlan?.route_assessments ?? []).map((route) => {
                    const isPrimary = recommendedRouteIds.has(route.route_id);
                    if (isPrimary && !visibleLayers.primary_routes) return null;
                    if (!isPrimary && !visibleLayers.fallback_routes) return null;
                    const coords = resolveRoutePolyline(
                      scenarioTopology,
                      route.segment_ids,
                      route.zone_id,
                      route.destination_shelter_id
                    );
                    if (coords.length < 2) return null;
                    return (
                      <polyline
                        key={route.route_id}
                        points={toPointsString(coords, scenarioTopology.bounds)}
                        fill="none"
                        stroke={
                          !route.is_available
                            ? "#b91c1c"
                            : isPrimary
                            ? "#0f766e"
                            : "#1d4ed8"
                        }
                        strokeWidth={isPrimary ? 5 : 3.5}
                        strokeDasharray={!route.is_available ? "7 4" : undefined}
                        opacity={0.85}
                      >
                        <title>
                          {`${route.route_id}: ${route.zone_id} -> ${route.destination_shelter_id} (${
                            route.is_available ? "AVAILABLE" : "BLOCKED / INFEASIBLE"
                          })`}
                        </title>
                      </polyline>
                    );
                  })}

                  {/* Intermediate Junction Nodes */}
                  {visibleLayers.road_network
                    ? scenarioTopology.nodes
                        .filter((n) => n.node_type === "junction")
                        .map((jct) => {
                          const [jx, jy] = projectPoint(
                            [jct.location.lon, jct.location.lat],
                            scenarioTopology.bounds
                          );
                          return (
                            <g
                              key={jct.node_id}
                              role="button"
                              tabIndex={0}
                              aria-label={`Inspect junction ${jct.node_id}`}
                              onClick={() =>
                                setSelected({ kind: "scenario_junction", node: jct })
                              }
                              onKeyDown={(e) =>
                                handleKeyActivate(e, {
                                  kind: "scenario_junction",
                                  node: jct,
                                })
                              }
                              style={{ cursor: "pointer" }}
                            >
                              <circle
                                cx={jx}
                                cy={jy}
                                r={7}
                                fill="#f59e0b"
                                stroke="#0f172a"
                                strokeWidth={2}
                              />
                              <text
                                x={jx}
                                y={jy - 12}
                                textAnchor="middle"
                                fontSize="10"
                                fontWeight="700"
                                fill="#0f172a"
                              >
                                {jct.node_id}
                              </text>
                            </g>
                          );
                        })
                    : null}

                  {/* Hazard exposure rings from activePlan.hazard_impacts */}
                  {visibleLayers.flood_risks
                    ? (activePlan?.hazard_impacts ?? [])
                        .filter((h) => h.time_to_impact_minutes <= timelineMinute)
                        .map((impact) => {
                          const zoneNode = scenarioTopology.zones.find(
                            (z) => z.zone_id === impact.zone_id
                          );
                          if (!zoneNode) return null;
                          const [zx, zy] = projectPoint(
                            zoneNode.centroid,
                            scenarioTopology.bounds
                          );
                          const level = impact.impact_level.toUpperCase();
                          const radius =
                            level === "EXTREME" || level === "CRITICAL"
                              ? 42
                              : level === "HIGH"
                              ? 34
                              : 26;
                          return (
                            <circle
                              key={`haz-${impact.zone_id}`}
                              cx={zx}
                              cy={zy}
                              r={radius}
                              fill={
                                level === "EXTREME" || level === "CRITICAL"
                                  ? "rgba(185, 28, 28, 0.2)"
                                  : level === "HIGH"
                                  ? "rgba(217, 119, 6, 0.18)"
                                  : "rgba(245, 158, 11, 0.14)"
                              }
                              stroke={
                                level === "EXTREME" || level === "CRITICAL"
                                  ? "#b91c1c"
                                  : "#b45309"
                              }
                              strokeWidth={1.5}
                              strokeDasharray="4 3"
                            >
                              <title>
                                {`${impact.zone_id} Hazard ${impact.impact_level} (T+${impact.time_to_impact_minutes}m, severity ${impact.hazard_severity_index})`}
                              </title>
                            </circle>
                          );
                        })
                    : null}

                  {/* Exact Zone Centroids */}
                  {visibleLayers.village_boundaries
                    ? scenarioTopology.zones.map((zone) => {
                        const [zx, zy] = projectPoint(
                          zone.centroid,
                          scenarioTopology.bounds
                        );
                        const isMatch =
                          normalizedQuery.length > 0 &&
                          (zone.zone_id.toLowerCase().includes(normalizedQuery) ||
                            zone.name.toLowerCase().includes(normalizedQuery));
                        return (
                          <g
                            key={zone.zone_id}
                            role="button"
                            tabIndex={0}
                            aria-label={`Inspect zone ${zone.zone_id} ${zone.name}`}
                            onClick={() =>
                              setSelected({ kind: "zone", zoneId: zone.zone_id })
                            }
                            onKeyDown={(e) =>
                              handleKeyActivate(e, {
                                kind: "zone",
                                zoneId: zone.zone_id,
                              })
                            }
                            style={{ cursor: "pointer" }}
                          >
                            <circle
                              cx={zx}
                              cy={zy}
                              r={isMatch ? 14 : 11}
                              fill="#ffffff"
                              stroke={isMatch ? "#1d4ed8" : "#0f172a"}
                              strokeWidth={isMatch ? 3 : 2}
                            />
                            <text
                              x={zx}
                              y={zy - 16}
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="700"
                              fill="#0f172a"
                            >
                              {`${zone.zone_id} (${zone.name})`}
                            </text>
                          </g>
                        );
                      })
                    : null}

                  {/* Exact Human Shelter Locations */}
                  {visibleLayers.human_shelters
                    ? scenarioTopology.shelters.map((shelter) => {
                        const [sx, sy] = projectPoint(
                          shelter.coordinates,
                          scenarioTopology.bounds
                        );
                        return (
                          <g
                            key={shelter.shelter_id}
                            role="button"
                            tabIndex={0}
                            aria-label={`Inspect shelter ${shelter.shelter_id}`}
                            onClick={() =>
                              setSelected({
                                kind: "scenario_shelter",
                                shelter,
                              })
                            }
                            onKeyDown={(e) =>
                              handleKeyActivate(e, {
                                kind: "scenario_shelter",
                                shelter,
                              })
                            }
                            style={{ cursor: "pointer" }}
                          >
                            <rect
                              x={sx - 9}
                              y={sy - 9}
                              width={18}
                              height={18}
                              rx={3}
                              fill="#0f766e"
                              stroke="#ffffff"
                              strokeWidth={2}
                            />
                            <text
                              x={sx}
                              y={sy - 14}
                              textAnchor="middle"
                              fontSize="11"
                              fontWeight="700"
                              fill="#0f172a"
                            >
                              {shelter.shelter_id}
                            </text>
                            <title>{`${shelter.shelter_id}: ${shelter.name}`}</title>
                          </g>
                        );
                      })
                    : null}
                </svg>
              </div>
              )}

              <div className="tts-callout" style={{ fontSize: "0.78rem" }}>
                <strong>Scenario Road Segments &amp; Complete Junction Graph:</strong>
                <ul style={{ margin: "0.35rem 0 0", paddingLeft: "1.2rem" }}>
                  {scenarioTopology.road_segments.map((seg) => {
                    const isBlocked =
                      seg.status === "CLOSED" ||
                      seg.status === "FLOODED" ||
                      blockedSegmentsInPlan.has(seg.segment_id);
                    const scheduledMin = scheduledClosures[seg.segment_id];
                    return (
                      <li key={seg.segment_id} className="mono">
                        {seg.segment_id}: {seg.from_node} &rarr; {seg.to_node} [
                        {isBlocked
                          ? "BLOCKED"
                          : typeof scheduledMin === "number"
                            ? `CLOSES @ T+${scheduledMin}m`
                            : seg.status}
                        ] &middot; complete LineString ({seg.exact_coordinates.length} pts, synthetic)
                      </li>
                    );
                  })}
                </ul>
              </div>
            </div>

            <aside
              className="tts-panel tts-stack"
              aria-label="Selected scenario feature details"
            >
              <div className="tts-panel__header">
                <h3 className="tts-panel__title" style={{ fontSize: "0.94rem" }}>
                  <MapPin size={16} aria-hidden="true" />
                  Scenario Feature Inspector
                </h3>
              </div>

              {!selected ? (
                <p
                  style={{
                    fontSize: "0.84rem",
                    color: "var(--tts-text-muted)",
                    margin: 0,
                  }}
                >
                  Click or press Enter on any zone, shelter, or mapped road
                  segment to inspect scenario-consistent metrics.
                </p>
              ) : null}

              {selected?.kind === "scenario_shelter" ? (
                <div className="tts-stack">
                  <div className="mono" style={{ fontWeight: 700 }}>
                    {selected.shelter.shelter_id}
                  </div>
                  <div>{selected.shelter.name}</div>
                  <div className="mono" style={{ fontSize: "0.78rem" }}>
                    Coords: {selected.shelter.coordinates[1]},{" "}
                    {selected.shelter.coordinates[0]}
                  </div>
                  <div className="tabular" style={{ fontSize: "0.84rem" }}>
                    Total: {selected.shelter.total_capacity} &middot; Available:{" "}
                    <strong>{selected.shelter.available_capacity}</strong>
                  </div>
                  <div style={{ fontSize: "0.82rem" }}>
                    Medical: {selected.shelter.has_medical_support ? "Yes" : "No"}{" "}
                    &middot; Backup Power:{" "}
                    {selected.shelter.has_backup_power ? "Yes" : "No"}
                  </div>
                </div>
              ) : null}

              {selected?.kind === "scenario_junction" ? (
                <div className="tts-stack">
                  <div className="mono" style={{ fontWeight: 700 }}>
                    {selected.node.node_id}
                  </div>
                  <span className="tts-badge tts-badge--warning">
                    INTERMEDIATE JUNCTION (SYNTHETIC)
                  </span>
                  <div className="mono" style={{ fontSize: "0.78rem" }}>
                    Coords: {selected.node.location.lat},{" "}
                    {selected.node.location.lon}
                  </div>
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
                          No active scenario TTS result for {selected.zoneId}.
                        </div>
                      );
                    }
                    const timing = evaluateZoneTimingSemantics(
                      tts,
                      activePlan?.route_assessments ?? [],
                      activePlan?.shelter_allocations ?? [],
                      activePlan?.division_assessments ?? []
                    );
                    return (
                      <div className="tts-stack" style={{ fontSize: "0.84rem" }}>
                        <ZoneStatusBadge status={tts.evacuation_status} />
                        <div className="tabular">
                          {timing.isTimingAvailable ? (
                            <>
                              Full T_safety: {timing.totalTtsLabel} (Prep{" "}
                              {timing.preparationMinutes}m + Transit {timing.transitLabel})
                            </>
                          ) : (
                            <>
                              Prep Estimate: {timing.preparationMinutes}m &middot; Transit:{" "}
                              {timing.transitLabel}
                            </>
                          )}{" "}
                          &middot; T_impact: {tts.time_to_impact_minutes}m (Simulated Horizon) &middot;{" "}
                          <strong>{timing.marginDisplayLabel}</strong>
                        </div>
                        {timing.infeasibilityReason ? (
                          <div style={{ color: "var(--tts-critical)", fontSize: "0.8rem" }}>
                            {timing.infeasibilityReason}
                          </div>
                        ) : null}
                        <div className="mono">ref: {tts.calculation_ref}</div>
                      </div>
                    );
                  })()}
                </div>
              ) : null}

              {selected?.kind === "scenario_segment" ? (
                <div className="tts-stack">
                  <div className="mono" style={{ fontWeight: 700 }}>
                    {selected.segment.segment_id}
                  </div>
                  <div className="mono" style={{ fontSize: "0.8rem" }}>
                    {selected.segment.from_node} &rarr;{" "}
                    {selected.segment.to_node}
                  </div>
                  <span
                    className={`tts-badge ${
                      selected.isBlocked
                        ? "tts-badge--critical"
                        : "tts-badge--verified"
                    }`}
                  >
                    {selected.isBlocked ? "BLOCKED" : selected.segment.status}
                  </span>
                </div>
              ) : null}
            </aside>
          </div>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns:
              "minmax(210px, 250px) minmax(0, 1fr) minmax(240px, 290px)",
            gap: "1rem",
            alignItems: "start",
          }}
        >
          {/* Left Controls: Search, Timeline, Layers */}
          <div className="tts-stack">
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="map-feature-search">
                <Search size={13} aria-hidden="true" /> Search Map Features
              </label>
              <input
                id="map-feature-search"
                className="tts-input"
                type="search"
                placeholder="ZONE-PORT-02, SHLT-NORTH-01..."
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
                max={maxTimelineMinute}
                step={15}
                value={timelineMinute}
                onChange={(event) =>
                  setTimelineMinute(Number(event.target.value))
                }
              />
              <span style={{ fontSize: "0.75rem", color: "var(--tts-text-muted)" }}>
                Active predicted flood polygons: {activeFloods.length}
              </span>
            </div>

            <div>
              <div
                className="tts-label"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.35rem",
                  marginBottom: "0.4rem",
                }}
              >
                <Layers size={14} aria-hidden="true" /> Map Layers (12)
              </div>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "0.25rem",
                }}
              >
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

          {/* Center GeoJSON Schematic Canvas + Legend */}
          <div className="tts-stack">
            {rendererMode === "maplibre" ? (
              <MapLibreVectorCanvas
                bounds={syntheticGeoJson.bounds}
                zonesGeoJson={syntheticGeoJson.zonesGeoJson}
                roadsGeoJson={syntheticGeoJson.roadsGeoJson}
                routesGeoJson={syntheticGeoJson.routesGeoJson}
                hazardsGeoJson={syntheticGeoJson.hazardsGeoJson}
                sheltersGeoJson={syntheticGeoJson.sheltersGeoJson}
                zoomScale={zoom}
                onWebGLUnsupported={handleWebGLUnsupported}
                onSelectFeature={handleMapLibreSelectFeature}
                ariaLabel="Interactive Bay Harbor District MapLibre GL evacuation map"
              />
            ) : (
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
                {visibleLayers.district_boundary ? (
                  <polygon
                    points={toPointsString(dataset.district_boundary)}
                    fill="#f8fafc"
                    stroke="#475569"
                    strokeWidth={2}
                    strokeDasharray="6 4"
                  />
                ) : null}

                {visibleLayers.village_boundaries
                  ? dataset.zones.map((zone) => {
                      const isMatch =
                        normalizedQuery.length > 0 &&
                        (zone.zone_id.toLowerCase().includes(normalizedQuery) ||
                          zone.village_name
                            .toLowerCase()
                            .includes(normalizedQuery));
                      const [cx, cy] = projectPoint(zone.centroid);
                      return (
                        <g
                          key={zone.zone_id}
                          role="button"
                          tabIndex={0}
                          aria-label={`Inspect zone ${zone.zone_id} ${zone.village_name}`}
                          onClick={() =>
                            setSelected({ kind: "zone", zoneId: zone.zone_id })
                          }
                          onKeyDown={(e) =>
                            handleKeyActivate(e, {
                              kind: "zone",
                              zoneId: zone.zone_id,
                            })
                          }
                          style={{ cursor: "pointer" }}
                        >
                          <polygon
                            points={toPointsString(zone.polygon)}
                            fill={
                              isMatch
                                ? "rgba(29, 78, 216, 0.16)"
                                : "rgba(148, 163, 184, 0.12)"
                            }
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
                            {`${zone.zone_id} (${zone.village_name})`}
                          </text>
                        </g>
                      );
                    })
                  : null}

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
                        stroke={
                          poly.severity === "EXTREME" ? "#b91c1c" : "#b45309"
                        }
                        strokeWidth={1.5}
                        strokeDasharray="3 3"
                      />
                    ))
                  : null}

                {dataset.road_segments.map((seg) => {
                  const isClosed =
                    seg.status === "CLOSED" || seg.status === "FLOODED";
                  if (isClosed && !visibleLayers.road_closures) return null;
                  if (!isClosed && !visibleLayers.road_network) return null;
                  return (
                    <polyline
                      key={seg.segment_id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Inspect road ${seg.segment_id} status ${seg.status}`}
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
                        setSelected({
                          kind: "segment",
                          segmentId: seg.segment_id,
                        })
                      }
                      onKeyDown={(e) =>
                        handleKeyActivate(e, {
                          kind: "segment",
                          segmentId: seg.segment_id,
                        })
                      }
                      style={{ cursor: "pointer" }}
                    />
                  );
                })}

                {matchingRoutes.map(({ route, segments, isPrimary }) => {
                  if (isPrimary && !visibleLayers.primary_routes) return null;
                  if (!isPrimary && !visibleLayers.fallback_routes) return null;
                  return segments.map((seg) => (
                    <polyline
                      key={`${route.route_id}-${seg.segment_id}`}
                      points={toPointsString(seg.coordinates)}
                      fill="none"
                      stroke={
                        !route.is_available
                          ? "#b91c1c"
                          : isPrimary
                          ? "#0f766e"
                          : "#1d4ed8"
                      }
                      strokeWidth={isPrimary ? 5 : 4}
                      strokeDasharray={isPrimary ? undefined : "8 4"}
                      opacity={0.9}
                    />
                  ));
                })}

                {visibleLayers.households
                  ? dataset.households.map((hh) => {
                      const [x, y] = projectPoint(hh.coordinates);
                      const isMatch =
                        normalizedQuery.length > 0 &&
                        hh.household_id
                          .toLowerCase()
                          .includes(normalizedQuery);
                      return (
                        <circle
                          key={hh.household_id}
                          role="button"
                          tabIndex={0}
                          aria-label={`Inspect household ${hh.household_id}`}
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
                          onKeyDown={(e) =>
                            handleKeyActivate(e, {
                              kind: "household",
                              household: hh,
                            })
                          }
                          style={{ cursor: "pointer" }}
                        >
                          <title>{`${hh.household_id} (${hh.village_name})`}</title>
                        </circle>
                      );
                    })
                  : null}

                {visibleLayers.critical_infrastructure
                  ? dataset.critical_infrastructure.map((infra) => {
                      const [x, y] = projectPoint(infra.coordinates);
                      return (
                        <g
                          key={infra.infra_id}
                          role="button"
                          tabIndex={0}
                          aria-label={`Inspect critical infrastructure ${infra.name}`}
                          onClick={() =>
                            setSelected({ kind: "infra", infra })
                          }
                          onKeyDown={(e) =>
                            handleKeyActivate(e, { kind: "infra", infra })
                          }
                          style={{ cursor: "pointer" }}
                        >
                          <polygon
                            points={`${x},${y - 8} ${x + 8},${y} ${x},${y + 8} ${x - 8},${y}`}
                            fill="#1d4ed8"
                            stroke="#ffffff"
                            strokeWidth={1.5}
                          />
                          <title>{`${infra.infra_id}: ${infra.name}`}</title>
                        </g>
                      );
                    })
                  : null}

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
                      role="button"
                      tabIndex={0}
                      aria-label={`Inspect shelter ${shelter.shelter_id}`}
                      onClick={() => setSelected({ kind: "shelter", shelter })}
                      onKeyDown={(e) =>
                        handleKeyActivate(e, { kind: "shelter", shelter })
                      }
                      style={{ cursor: "pointer" }}
                    >
                      <rect
                        x={x - 8}
                        y={y - 8}
                        width={16}
                        height={16}
                        rx={3}
                        fill={
                          shelter.shelter_kind === "HUMAN"
                            ? "#0f766e"
                            : "#7c2d12"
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
            )}

            <div
              className="tts-callout"
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "0.65rem",
                fontSize: "0.78rem",
              }}
            >
              <span>
                <strong style={{ color: "#0f766e" }}>■</strong> Human Shelter
              </span>
              <span>
                <strong style={{ color: "#7c2d12" }}>■</strong> Livestock Shelter
              </span>
              <span>
                <strong style={{ color: "#1d4ed8" }}>◆</strong> Critical Infrastructure
              </span>
              <span>
                <strong style={{ color: "#0f766e" }}>━━</strong> Primary Route (Teal)
              </span>
              <span>
                <strong style={{ color: "#1d4ed8" }}>---</strong> Fallback Route
              </span>
              <span>
                <strong style={{ color: "#b91c1c" }}>---</strong> Blocked Road
              </span>
              <span>
                <strong style={{ color: "#b45309" }}>●</strong> Assistance Household
              </span>
              <span>
                <strong style={{ color: "#b91c1c" }}>▲</strong> Field Observation
              </span>
            </div>
          </div>

          {/* Right Detail Drawer */}
          <aside
            className="tts-panel tts-stack"
            aria-label="Selected map feature details"
          >
            <div className="tts-panel__header">
              <h3 className="tts-panel__title" style={{ fontSize: "0.94rem" }}>
                <MapPin size={16} aria-hidden="true" />
                Feature Inspector
              </h3>
            </div>

            {!selected ? (
              <p
                style={{
                  fontSize: "0.84rem",
                  color: "var(--tts-text-muted)",
                  margin: 0,
                }}
              >
                Click or press Enter on any zone, shelter, household,
                infrastructure node, or road segment to inspect details.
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
                  Medical: {selected.shelter.has_medical_support ? "Yes" : "No"}{" "}
                  &middot; Backup Power:{" "}
                  {selected.shelter.has_backup_power ? "Yes" : "No"}
                </div>
              </div>
            ) : null}

            {selected?.kind === "infra" ? (
              <div className="tts-stack">
                <div className="mono" style={{ fontWeight: 700 }}>
                  {selected.infra.infra_id}
                </div>
                <div>{selected.infra.name}</div>
                <div className="tts-badge tts-badge--info">
                  {selected.infra.facility_type} ({selected.infra.provenance})
                </div>
                <div className="mono" style={{ fontSize: "0.82rem" }}>
                  Zone: {selected.infra.zone_id}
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
                {zoneTtsById.get(selected.household.zone_id) ? (
                  <ZoneStatusBadge
                    status={
                      zoneTtsById.get(selected.household.zone_id)!
                        .evacuation_status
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
                        No active scenario TTS result for {selected.zoneId}.
                      </div>
                    );
                  }
                  const timing = evaluateZoneTimingSemantics(
                    tts,
                    activePlan?.route_assessments ?? [],
                    activePlan?.shelter_allocations ?? [],
                    activePlan?.division_assessments ?? []
                  );
                  return (
                    <div className="tts-stack" style={{ fontSize: "0.84rem" }}>
                      <ZoneStatusBadge status={tts.evacuation_status} />
                      <div className="tabular">
                        {timing.isTimingAvailable ? (
                          <>
                            Full T_safety: {timing.totalTtsLabel} (Prep{" "}
                            {timing.preparationMinutes}m + Transit {timing.transitLabel})
                          </>
                        ) : (
                          <>
                            Prep Estimate: {timing.preparationMinutes}m &middot; Transit:{" "}
                            {timing.transitLabel}
                          </>
                        )}{" "}
                        &middot; T_impact: {tts.time_to_impact_minutes}m &middot;{" "}
                        <strong>{timing.marginDisplayLabel}</strong>
                      </div>
                      {timing.infeasibilityReason ? (
                        <div style={{ color: "var(--tts-critical)", fontSize: "0.8rem" }}>
                          {timing.infeasibilityReason}
                        </div>
                      ) : null}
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
                    </>
                  );
                })()}
              </div>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}
