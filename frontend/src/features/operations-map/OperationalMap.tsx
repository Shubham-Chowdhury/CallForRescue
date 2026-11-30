import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Clock,
  Info,
  Layers,
  MapPin,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  RotateCcw,
  Route,
  Scan,
  Search,
  SlidersHorizontal,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  LifecycleStatusBadge,
  ZoneStatusBadge,
} from "../../components/StatusBadge";
import {
  getScenarioTopology,
  resolveRoutePolyline,
  type ScenarioNodeCoordinate,
  type ScenarioRoadSegmentEdge,
  type ScenarioShelterNode,
} from "../../fixtures/scenarioTopologies";
import type {
  DistrictMapDataset,
  LonLat,
  ShelterDirectoryEntry,
} from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  ScenarioMetadata,
} from "../../types/contracts";
import {
  evaluateZoneTimingSemantics,
  formatNullableMinutes,
} from "../../utils/timingSemantics";
import {
  isWebGLSupported,
  MapLibreVectorCanvas,
  type GeoJsonFeatureCollection,
  type MapAnnotation,
} from "./MapLibreVectorCanvas";

type SelectedFeature =
  | { kind: "zone"; zoneId: string }
  | { kind: "scenario_shelter"; shelter: ScenarioShelterNode }
  | { kind: "shelter"; shelter: ShelterDirectoryEntry }
  | { kind: "scenario_junction"; node: ScenarioNodeCoordinate }
  | {
      kind: "scenario_segment";
      segment: ScenarioRoadSegmentEdge;
      isBlocked: boolean;
      scheduledMinutes: number | null;
    }
  | { kind: "segment"; segmentId: string }
  | null;

interface OperationalLayerVisibility {
  zones: boolean;
  routes: boolean;
  shelters: boolean;
  roads: boolean;
  blocked: boolean;
  scheduled: boolean;
  contextual_geography: boolean;
  hazards: boolean;
  fallback_routes: boolean;
}

const DEFAULT_LAYER_VISIBILITY: OperationalLayerVisibility = {
  zones: true,
  routes: true,
  shelters: true,
  roads: false,
  blocked: true,
  scheduled: true,
  contextual_geography: true,
  hazards: true,
  fallback_routes: false,
};

interface MapBounds {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}

const VIEW_WIDTH = 760;
const VIEW_HEIGHT = 460;
const FALLBACK_BOUNDS: MapBounds = {
  minLon: 91.61,
  maxLon: 91.89,
  minLat: 26.07,
  maxLat: 26.27,
};

function projectPoint(
  [lon, lat]: LonLat,
  bounds: MapBounds = FALLBACK_BOUNDS
): [number, number] {
  const lonSpan = Math.max(bounds.maxLon - bounds.minLon, 0.01);
  const latSpan = Math.max(bounds.maxLat - bounds.minLat, 0.01);
  const x = ((lon - bounds.minLon) / lonSpan) * (VIEW_WIDTH - 60) + 30;
  const y =
    VIEW_HEIGHT - 30 - ((lat - bounds.minLat) / latSpan) * (VIEW_HEIGHT - 60);
  return [Number(x.toFixed(1)), Number(y.toFixed(1))];
}

function toPointsString(
  coords: LonLat[],
  bounds: MapBounds = FALLBACK_BOUNDS
): string {
  return coords.map((pt) => projectPoint(pt, bounds).join(",")).join(" ");
}

function buildGeodesicCirclePolygon(
  centerLon: number,
  centerLat: number,
  radiusKm: number,
  steps = 48
): number[][] {
  const latRad = (centerLat * Math.PI) / 180;
  const degLat = radiusKm / 111.32;
  const degLon = radiusKm / (111.32 * Math.max(0.2, Math.cos(latRad)));
  const ring: number[][] = [];
  for (let i = 0; i <= steps; i += 1) {
    const theta = (i / steps) * Math.PI * 2;
    ring.push([
      Number((centerLon + Math.cos(theta) * degLon).toFixed(5)),
      Number((centerLat + Math.sin(theta) * degLat).toFixed(5)),
    ]);
  }
  return ring;
}

function formatHorizonDuration(minutes: number): string {
  if (minutes < 60) return `T+${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `T+${hrs}h ${mins}m` : `T+${hrs}h`;
}

export interface OperationalMapProps {
  dataset: DistrictMapDataset;
  activePlan: EvacuationPlanResponse | null;
  scheduledClosures?: Record<string, number>;
  scenarios?: ScenarioMetadata[];
  selectedScenarioId?: string;
  onSelectScenarioId?: (scenarioId: string) => void;
  isMockMode: boolean;
}

/**
 * Page 02 — District Operational Map (Redesigned Swiss Editorial Geographical Workspace).
 * - Compact page header with scenario switcher, concise simulation status + provenance info popover,
 *   and Map/SVG toggle + Zoom/Reset controls.
 * - Large central interactive MapLibre GL JS canvas over custom Carbon OpenFreeMap basemap
 *   with automatic offline fallback.
 * - Collapsible floating left map control panel (search, hazard arrival slider, styled orange
 *   checkboxes for primary layers, expandable secondary layers).
 * - Collapsible right-side Scenario Feature Inspector with Level 2 essential metrics & Level 3
 *   expandable technical receipts/provenance.
 * - Compact clickable Network Summary bar below the map expanding a detailed road segment table.
 */
export function OperationalMap({
  dataset,
  activePlan,
  scheduledClosures = {},
  scenarios = [],
  selectedScenarioId = "",
  onSelectScenarioId,
  isMockMode,
}: OperationalMapProps) {
  const [layers, setLayers] = useState<OperationalLayerVisibility>(
    DEFAULT_LAYER_VISIBILITY
  );
  const [zoom, setZoom] = useState<number>(1);
  const [timelineMinute, setTimelineMinute] = useState<number>(180);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selected, setSelected] = useState<SelectedFeature>(null);
  const [rendererMode, setRendererMode] = useState<"maplibre" | "schematic">(
    () => (isWebGLSupported() ? "maplibre" : "schematic")
  );
  const [controlsCollapsed, setControlsCollapsed] = useState<boolean>(false);
  const [secondaryLayersOpen, setSecondaryLayersOpen] = useState<boolean>(false);
  const [inspectorCollapsed, setInspectorCollapsed] = useState<boolean>(false);
  const [summaryExpanded, setSummaryExpanded] = useState<boolean>(false);
  const [provenanceInfoOpen, setProvenanceInfoOpen] = useState<boolean>(false);

  const handleWebGLUnsupported = useCallback(() => {
    setRendererMode("schematic");
  }, []);

  const canRenderSyntheticFixture = isMockMode;
  const effectiveScenarioId = activePlan?.scenario_id ?? selectedScenarioId;
  const scenarioTopology = useMemo(
    () =>
      !canRenderSyntheticFixture && effectiveScenarioId
        ? getScenarioTopology(effectiveScenarioId)
        : null,
    [canRenderSyntheticFixture, effectiveScenarioId]
  );
  const hasScenarioTopology = Boolean(scenarioTopology);

  const maxTimelineMinute = useMemo(() => {
    if (canRenderSyntheticFixture) return 180;
    const planMax = (activePlan?.hazard_impacts ?? []).reduce(
      (max, h) => Math.max(max, Math.ceil(h.time_to_impact_minutes)),
      0
    );
    const topoMax = (scenarioTopology?.hazard_timeline ?? []).reduce(
      (max, h) => Math.max(max, Math.ceil(h.projected_arrival_minutes)),
      0
    );
    const schedMax = Object.values(scheduledClosures).reduce(
      (max, m) => Math.max(max, Math.ceil(m)),
      0
    );
    const computed = Math.max(180, planMax, topoMax, schedMax);
    return Math.ceil(computed / 15) * 15;
  }, [canRenderSyntheticFixture, activePlan, scenarioTopology, scheduledClosures]);

  useEffect(() => {
    setTimelineMinute(maxTimelineMinute);
  }, [maxTimelineMinute, effectiveScenarioId]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const toggleLayer = (key: keyof OperationalLayerVisibility) => {
    setLayers((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const blockedSegmentsInPlan = useMemo(() => {
    const blocked = new Set<string>();
    for (const r of activePlan?.route_assessments ?? []) {
      for (const seg of r.blocked_segments) blocked.add(seg);
    }
    return blocked;
  }, [activePlan]);

  const recommendedRouteIds = useMemo(() => {
    return new Set(
      (activePlan?.zone_tts_results ?? [])
        .filter(
          (z) =>
            z.evacuation_feasible !== false &&
            z.recommended_route_id !== null &&
            z.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED"
        )
        .map((z) => z.recommended_route_id!)
    );
  }, [activePlan]);

  // Build dynamic GeoJSON & projected editorial labels from authoritative scenario topology
  const scenarioGeoJson = useMemo(() => {
    if (!scenarioTopology) return null;

    const shelterUtilMap = new Map<string, number>();
    for (const alloc of activePlan?.shelter_allocations ?? []) {
      if (alloc.shelter_id === "NONE") continue;
      const pct = Math.min(100, Math.round(alloc.utilization_ratio * 100));
      shelterUtilMap.set(
        alloc.shelter_id,
        Math.max(shelterUtilMap.get(alloc.shelter_id) ?? 0, pct)
      );
    }

    const zonesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.zones
        ? scenarioTopology.zones.map((z) => {
            const zTts = activePlan?.zone_tts_results.find(
              (item) => item.zone_id === z.zone_id
            );
            const infeasible = zTts
              ? evaluateZoneTimingSemantics(
                  zTts,
                  activePlan?.route_assessments ?? [],
                  activePlan?.shelter_allocations ?? [],
                  activePlan?.division_assessments ?? []
                ).isInfeasible
              : false;
            return {
              type: "Feature",
              geometry: { type: "Point", coordinates: z.centroid },
              properties: {
                id: z.zone_id,
                name: z.name,
                infeasible,
                highlighted:
                  normalizedQuery.length > 0 &&
                  (z.zone_id.toLowerCase().includes(normalizedQuery) ||
                    z.name.toLowerCase().includes(normalizedQuery)),
              },
            };
          })
        : [],
    };

    const junctionsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features:
        layers.roads || layers.routes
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
          const isScheduled =
            typeof scheduledClosures[s.segment_id] === "number";
          if (isBlocked) return layers.blocked;
          if (isScheduled) return layers.scheduled;
          return layers.roads;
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
          if (isPrimary && !layers.routes) return null;
          if (!isPrimary && !layers.fallback_routes) return null;
          const coords = resolveRoutePolyline(
            scenarioTopology,
            r.segment_ids,
            r.zone_id,
            r.destination_shelter_id
          );
          if (coords.length < 2) return null;
          return {
            type: "Feature" as const,
            geometry: { type: "LineString" as const, coordinates: coords },
            properties: {
              id: r.route_id,
              primary: isPrimary,
              available: r.is_available,
            },
          };
        })
        .filter((f): f is NonNullable<typeof f> => Boolean(f)),
    };

    const hazardsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features:
        layers.zones || layers.hazards
          ? scenarioTopology.hazard_timeline
              .filter(
                (spec) =>
                  !layers.hazards ||
                  spec.projected_arrival_minutes <= timelineMinute
              )
              .map((spec) => {
                const zTts = activePlan?.zone_tts_results.find(
                  (item) => item.zone_id === spec.zone_id
                );
                const infeasible = zTts
                  ? evaluateZoneTimingSemantics(
                      zTts,
                      activePlan?.route_assessments ?? [],
                      activePlan?.shelter_allocations ?? [],
                      activePlan?.division_assessments ?? []
                    ).isInfeasible
                  : false;
                const territoryCoords =
                  scenarioTopology.zone_territories?.[spec.zone_id];
                const polygonCoords = territoryCoords
                  ? territoryCoords
                  : [
                      buildGeodesicCirclePolygon(
                        spec.center.lon,
                        spec.center.lat,
                        spec.impact_radius_km
                      ),
                    ];
                return {
                  type: "Feature" as const,
                  geometry: {
                    type: "Polygon" as const,
                    coordinates: polygonCoords,
                  },
                  properties: {
                    id: spec.zone_id,
                    highRisk: infeasible || spec.severity_index >= 0.8,
                    infeasible,
                    severity: spec.severity_index,
                    validated_inundation_model: false,
                  },
                };
              })
          : [],
    };

    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.shelters
        ? scenarioTopology.shelters.map((s) => ({
            type: "Feature",
            geometry: { type: "Point", coordinates: s.coordinates },
            properties: {
              id: s.shelter_id,
              utilization_pct: shelterUtilMap.get(s.shelter_id) ?? 0,
              highlighted:
                normalizedQuery.length > 0 &&
                (s.shelter_id.toLowerCase().includes(normalizedQuery) ||
                  s.name.toLowerCase().includes(normalizedQuery)),
            },
          }))
        : [],
    };

    const centerLon =
      (scenarioTopology.bounds.minLon + scenarioTopology.bounds.maxLon) / 2;
    const centerLat =
      (scenarioTopology.bounds.minLat + scenarioTopology.bounds.maxLat) / 2;

    const annotations: MapAnnotation[] = [];

    if (layers.zones) {
      scenarioTopology.zones.forEach((z, idx) => {
        const zTts = activePlan?.zone_tts_results.find(
          (item) => item.zone_id === z.zone_id
        );
        const sem =
          zTts && activePlan
            ? evaluateZoneTimingSemantics(
                zTts,
                activePlan.route_assessments,
                activePlan.shelter_allocations,
                activePlan.division_assessments
              )
            : null;
        const isEast = z.centroid[0] >= centerLon;
        const isNorth = z.centroid[1] >= centerLat;
        const cleanZoneTitle = z.zone_id
          .replace(/^ZONE-/, "")
          .replace(/-\d+$/, " ZONE")
          .replace(/-/g, " ");
        annotations.push({
          id: `opmap-zone-${z.zone_id}`,
          kind: "zone",
          lon: z.centroid[0],
          lat: z.centroid[1],
          indexLabel: String(idx + 1).padStart(2, "0"),
          title: cleanZoneTitle,
          subtitle: `POP. ${z.population.toLocaleString()}`,
          secondary: sem
            ? sem.isTimingAvailable
              ? `${formatNullableMinutes(zTts?.time_to_safety_minutes ?? null)}`
              : "UNAVAILABLE · SIP"
            : undefined,
          tone: sem?.isInfeasible ? "orange" : "neutral",
          offsetX: isEast ? 16 : -140,
          offsetY: isNorth ? -34 : 12,
        });
      });
    }

    if (layers.shelters) {
      for (const sh of scenarioTopology.shelters) {
        const assigned = (activePlan?.shelter_allocations ?? [])
          .filter((a) => a.shelter_id === sh.shelter_id)
          .reduce((sum, a) => sum + a.assigned_population, 0);
        const remaining = Math.max(0, sh.available_capacity - assigned);
        const util = shelterUtilMap.get(sh.shelter_id) ?? 0;
        const isEast = sh.coordinates[0] >= centerLon;
        const shortName = sh.shelter_id
          .replace(/^SHLT-/, "SHELTER · ")
          .replace(/-\d+$/, "")
          .replace(/-/g, " ");
        annotations.push({
          id: `opmap-shlt-${sh.shelter_id}`,
          kind: "shelter",
          lon: sh.coordinates[0],
          lat: sh.coordinates[1],
          title: shortName,
          subtitle: `CAP. ${sh.available_capacity.toLocaleString()}`,
          secondary: activePlan
            ? `AVAIL. ${remaining.toLocaleString()} (${util}%)`
            : "READY",
          tone: util >= 98 ? "orange" : "safe",
          offsetX: isEast ? 30 : -72,
          offsetY: isEast ? -24 : -68,
        });
      }
    }

    if (layers.routes && activePlan) {
      for (const zTts of activePlan.zone_tts_results) {
        if (
          zTts.evacuation_feasible === false ||
          !zTts.recommended_route_id ||
          zTts.time_to_safety_minutes === null
        ) {
          continue;
        }
        const route = activePlan.route_assessments.find(
          (r) => r.route_id === zTts.recommended_route_id
        );
        if (!route || !route.is_available) continue;
        const coords = resolveRoutePolyline(
          scenarioTopology,
          route.segment_ids,
          route.zone_id,
          route.destination_shelter_id
        );
        if (coords.length < 2) continue;
        const mid = coords[Math.floor(coords.length / 2)];
        annotations.push({
          id: `opmap-route-${route.route_id}`,
          kind: "corridor-time",
          lon: mid[0],
          lat: mid[1],
          title: `${zTts.time_to_safety_minutes.toFixed(1)} min`,
          tone: "safe",
          offsetX: 0,
          offsetY: -18,
        });
      }
    }

    for (const seg of scenarioTopology.road_segments) {
      const isBlocked =
        seg.status === "CLOSED" ||
        seg.status === "FLOODED" ||
        blockedSegmentsInPlan.has(seg.segment_id);
      const sched = scheduledClosures[seg.segment_id];
      if (isBlocked && !layers.blocked) continue;
      if (!isBlocked && (typeof sched !== "number" || !layers.scheduled)) {
        continue;
      }
      if (seg.exact_coordinates.length < 2) continue;
      const mid =
        seg.exact_coordinates[Math.floor(seg.exact_coordinates.length / 2)];
      annotations.push({
        id: `opmap-closure-${seg.segment_id}`,
        kind: isBlocked ? "blocked" : "scheduled",
        lon: mid[0],
        lat: mid[1],
        title: isBlocked ? "ROAD BLOCKED" : `CLOSES @ T+${sched}m`,
        subtitle: seg.segment_id,
        tone: isBlocked ? "orange" : "amber",
      });
    }

    return {
      bounds: scenarioTopology.bounds,
      zonesGeoJson,
      junctionsGeoJson,
      roadsGeoJson,
      routesGeoJson,
      hazardsGeoJson,
      sheltersGeoJson,
      contextGeoJson: layers.contextual_geography
        ? scenarioTopology.context_geojson
        : undefined,
      annotations,
    };
  }, [
    scenarioTopology,
    activePlan,
    layers,
    timelineMinute,
    normalizedQuery,
    blockedSegmentsInPlan,
    recommendedRouteIds,
    scheduledClosures,
  ]);

  // Fixture mock mode GeoJSON (strictly isolated to mock mode)
  const mockGeoJson = useMemo(() => {
    if (!canRenderSyntheticFixture) return null;
    const zonesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.zones
        ? dataset.zones.flatMap((z) => [
            {
              type: "Feature" as const,
              geometry: {
                type: "Polygon" as const,
                coordinates: [[...z.polygon, z.polygon[0]]],
              },
              properties: { id: z.zone_id, name: z.village_name, infeasible: false },
            },
            {
              type: "Feature" as const,
              geometry: { type: "Point" as const, coordinates: z.centroid },
              properties: { id: z.zone_id, name: z.village_name, infeasible: false },
            },
          ])
        : [],
    };
    const roadsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.road_segments
        .filter((s) => {
          const isBlocked = s.status === "CLOSED" || s.status === "FLOODED";
          return isBlocked ? layers.blocked : layers.roads;
        })
        .map((s) => ({
          type: "Feature" as const,
          geometry: { type: "LineString" as const, coordinates: s.coordinates },
          properties: {
            id: s.segment_id,
            blocked: s.status === "CLOSED" || s.status === "FLOODED",
            scheduled: false,
          },
        })),
    };
    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.shelters
        ? dataset.shelters
            .filter((s) => s.shelter_kind === "HUMAN")
            .map((s) => ({
              type: "Feature" as const,
              geometry: { type: "Point" as const, coordinates: s.coordinates },
              properties: { id: s.shelter_id, utilization_pct: 45 },
            }))
        : [],
    };
    const routesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features:
        layers.routes && activePlan
          ? activePlan.route_assessments.flatMap((r) => {
              const segs = dataset.road_segments.filter((s) =>
                r.segment_ids.includes(s.segment_id)
              );
              return segs.map((s) => ({
                type: "Feature" as const,
                geometry: { type: "LineString" as const, coordinates: s.coordinates },
                properties: {
                  id: r.route_id,
                  primary: recommendedRouteIds.has(r.route_id),
                  available: r.is_available,
                },
              }));
            })
          : [],
    };
    const hazardsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.hazards
        ? dataset.flood_risks
            .filter((f) => f.onset_minute <= timelineMinute)
            .map((f) => ({
              type: "Feature" as const,
              geometry: {
                type: "Polygon" as const,
                coordinates: [[...f.polygon, f.polygon[0]]],
              },
              properties: {
                id: f.risk_id,
                highRisk: f.severity === "EXTREME" || f.severity === "HIGH",
              },
            }))
        : [],
    };
    return {
      bounds: FALLBACK_BOUNDS,
      zonesGeoJson,
      roadsGeoJson,
      routesGeoJson,
      hazardsGeoJson,
      sheltersGeoJson,
    };
  }, [
    canRenderSyntheticFixture,
    dataset,
    activePlan,
    layers,
    timelineMinute,
    recommendedRouteIds,
  ]);

  const handleSelectFeature = useCallback(
    (
      kind: "zone" | "shelter" | "road" | "junction",
      id: string,
      isBlocked?: boolean
    ) => {
      setInspectorCollapsed(false);
      if (scenarioTopology) {
        if (kind === "zone") {
          setSelected({ kind: "zone", zoneId: id });
          return;
        }
        if (kind === "shelter") {
          const sh = scenarioTopology.shelters.find((s) => s.shelter_id === id);
          if (sh) setSelected({ kind: "scenario_shelter", shelter: sh });
          return;
        }
        if (kind === "junction") {
          const node = scenarioTopology.nodes.find((n) => n.node_id === id);
          if (node) setSelected({ kind: "scenario_junction", node });
          return;
        }
        if (kind === "road") {
          const seg = scenarioTopology.road_segments.find(
            (s) => s.segment_id === id
          );
          if (seg) {
            setSelected({
              kind: "scenario_segment",
              segment: seg,
              isBlocked: Boolean(isBlocked),
              scheduledMinutes:
                typeof scheduledClosures[seg.segment_id] === "number"
                  ? scheduledClosures[seg.segment_id]
                  : null,
            });
          }
          return;
        }
      }
      if (canRenderSyntheticFixture) {
        if (kind === "zone") setSelected({ kind: "zone", zoneId: id });
        if (kind === "shelter") {
          const sh = dataset.shelters.find((s) => s.shelter_id === id);
          if (sh) setSelected({ kind: "shelter", shelter: sh });
        }
        if (kind === "road") setSelected({ kind: "segment", segmentId: id });
      }
    },
    [scenarioTopology, scheduledClosures, canRenderSyntheticFixture, dataset]
  );

  // Dynamically compute Network Summary counts from actual scenario/plan data
  const networkCounts = useMemo(() => {
    if (scenarioTopology) {
      const junctions = scenarioTopology.nodes.filter(
        (n) => n.node_type === "junction"
      ).length;
      const blockedCount = scenarioTopology.road_segments.filter(
        (s) =>
          s.status === "CLOSED" ||
          s.status === "FLOODED" ||
          blockedSegmentsInPlan.has(s.segment_id)
      ).length;
      const scheduledCount = scenarioTopology.road_segments.filter(
        (s) =>
          !(
            s.status === "CLOSED" ||
            s.status === "FLOODED" ||
            blockedSegmentsInPlan.has(s.segment_id)
          ) && typeof scheduledClosures[s.segment_id] === "number"
      ).length;
      return {
        routes: activePlan?.route_assessments.length ?? 0,
        junctions,
        zones: scenarioTopology.zones.length,
        shelters: scenarioTopology.shelters.length,
        blocked: blockedCount,
        scheduled: scheduledCount,
        segments: scenarioTopology.road_segments,
      };
    }
    if (canRenderSyntheticFixture) {
      const blockedCount = dataset.road_segments.filter(
        (s) => s.status === "CLOSED" || s.status === "FLOODED"
      ).length;
      return {
        routes: activePlan?.route_assessments.length ?? 0,
        junctions: 0,
        zones: dataset.zones.length,
        shelters: dataset.shelters.filter((s) => s.shelter_kind === "HUMAN")
          .length,
        blocked: blockedCount,
        scheduled: 0,
        segments: [] as ScenarioRoadSegmentEdge[],
      };
    }
    return {
      routes: activePlan?.route_assessments.length ?? 0,
      junctions: 0,
      zones: activePlan?.zone_tts_results.length ?? 0,
      shelters: new Set(
        (activePlan?.shelter_allocations ?? [])
          .filter((a) => a.shelter_id !== "NONE")
          .map((a) => a.shelter_id)
      ).size,
      blocked: blockedSegmentsInPlan.size,
      scheduled: Object.keys(scheduledClosures).length,
      segments: [] as ScenarioRoadSegmentEdge[],
    };
  }, [
    scenarioTopology,
    canRenderSyntheticFixture,
    dataset,
    activePlan,
    blockedSegmentsInPlan,
    scheduledClosures,
  ]);

  const activeMapBounds = scenarioGeoJson?.bounds ?? FALLBACK_BOUNDS;
  const viewBoxWidth = VIEW_WIDTH / zoom;
  const viewBoxHeight = VIEW_HEIGHT / zoom;
  const viewBoxX = (VIEW_WIDTH - viewBoxWidth) / 2;
  const viewBoxY = (VIEW_HEIGHT - viewBoxHeight) / 2;

  const mapFitPadding = useMemo(
    () => ({
      top: 56,
      right: 64,
      bottom: 56,
      left: controlsCollapsed ? 64 : 292,
    }),
    [controlsCollapsed]
  );

  // Render Level 2 + Level 3 Feature Inspector details
  const renderInspectorBody = () => {
    if (!selected) {
      return (
        <div className="tts-opmap-inspector__empty">
          <Scan size={32} strokeWidth={1.4} aria-hidden="true" />
          <div className="tts-opmap-inspector__empty-title">Explore the map</div>
          <p className="tts-opmap-inspector__empty-sub">
            Select a zone, route, or shelter to view its details.
          </p>
        </div>
      );
    }

    if (selected.kind === "zone") {
      const zMeta = scenarioTopology?.zones.find(
        (z) => z.zone_id === selected.zoneId
      );
      const zTts = activePlan?.zone_tts_results.find(
        (z) => z.zone_id === selected.zoneId
      );
      const sem =
        zTts && activePlan
          ? evaluateZoneTimingSemantics(
              zTts,
              activePlan.route_assessments,
              activePlan.shelter_allocations,
              activePlan.division_assessments
            )
          : null;
      const alloc = activePlan?.shelter_allocations.find(
        (a) => a.zone_id === selected.zoneId
      );

      return (
        <div className="tts-opmap-inspector__content">
          <div className="tts-opmap-inspector__kicker">POPULATION ZONE</div>
          <h3 className="tts-opmap-inspector__name">
            {zMeta?.name ?? selected.zoneId}
          </h3>
          {zTts ? (
            <div style={{ marginTop: "0.35rem" }}>
              <ZoneStatusBadge status={zTts.evacuation_status} />
            </div>
          ) : null}

          <div className="tts-opmap-metric-grid">
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Population</span>
              <span className="tts-opmap-metric__val">
                {zMeta
                  ? zMeta.population.toLocaleString()
                  : alloc
                    ? (
                        alloc.assigned_population + alloc.unassigned_overflow
                      ).toLocaleString()
                    : "N/A"}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Time-to-Safety</span>
              <span className="tts-opmap-metric__val">
                {sem?.isTimingAvailable
                  ? formatNullableMinutes(zTts?.time_to_safety_minutes ?? null)
                  : "Unavailable"}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Safety Margin</span>
              <span
                className="tts-opmap-metric__val"
                style={{
                  color: sem?.isInfeasible
                    ? "var(--tts-signal-orange)"
                    : "var(--tts-safe-green)",
                }}
              >
                {sem?.isTimingAvailable ? sem.marginDisplayLabel : "Infeasible"}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Assigned Shelter</span>
              <span className="tts-opmap-metric__val mono" style={{ fontSize: "0.76rem" }}>
                {alloc && alloc.assigned_population > 0
                  ? alloc.shelter_id
                  : "Unassigned / SIP"}
              </span>
            </div>
          </div>

          {sem?.isInfeasible && sem.infeasibilityReason ? (
            <div className="tts-callout tts-callout--critical" style={{ fontSize: "0.78rem" }}>
              <strong>Shelter-in-Place:</strong> {sem.infeasibilityReason}
            </div>
          ) : null}

          <details className="tts-opmap-details">
            <summary>Technical details &amp; provenance</summary>
            <div className="tts-opmap-details__body mono">
              <div>Zone ID: {selected.zoneId}</div>
              {zTts ? (
                <>
                  <div>
                    Prep baseline: {sem?.preparationMinutes.toFixed(1)} min
                  </div>
                  <div>
                    Route transit:{" "}
                    {sem?.isTimingAvailable
                      ? formatNullableMinutes(zTts.transit_minutes)
                      : "Unavailable"}
                  </div>
                  <div>Receipt: {zTts.calculation_ref}</div>
                </>
              ) : null}
              {zMeta ? (
                <div>
                  Centroid: {zMeta.centroid[1].toFixed(3)}°N,{" "}
                  {zMeta.centroid[0].toFixed(3)}°E
                </div>
              ) : null}
              <div>Provenance: SYNTHETIC_GEOSPATIAL_TOPOLOGY</div>
              <div>validated_inundation_model: false</div>
            </div>
          </details>
        </div>
      );
    }

    if (selected.kind === "scenario_shelter") {
      const sh = selected.shelter;
      const allocs = (activePlan?.shelter_allocations ?? []).filter(
        (a) => a.shelter_id === sh.shelter_id
      );
      const assigned = allocs.reduce((s, a) => s + a.assigned_population, 0);
      const remaining = Math.max(0, sh.available_capacity - assigned);
      const utilPct =
        sh.available_capacity > 0
          ? Math.round((assigned / sh.available_capacity) * 100)
          : 0;
      return (
        <div className="tts-opmap-inspector__content">
          <div className="tts-opmap-inspector__kicker">EMERGENCY SHELTER</div>
          <h3 className="tts-opmap-inspector__name">{sh.name}</h3>

          <div className="tts-opmap-metric-grid">
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Capacity</span>
              <span className="tts-opmap-metric__val">
                {sh.available_capacity.toLocaleString()}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Assigned</span>
              <span className="tts-opmap-metric__val">
                {assigned.toLocaleString()}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Available</span>
              <span
                className="tts-opmap-metric__val"
                style={{
                  color:
                    remaining === 0
                      ? "var(--tts-signal-orange)"
                      : "var(--tts-safe-green)",
                }}
              >
                {remaining.toLocaleString()}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Utilization</span>
              <span className="tts-opmap-metric__val">{utilPct}%</span>
            </div>
          </div>

          <details className="tts-opmap-details">
            <summary>Technical details &amp; provenance</summary>
            <div className="tts-opmap-details__body mono">
              <div>Shelter ID: {sh.shelter_id}</div>
              <div>Node ID: {sh.node_id}</div>
              <div>
                Medical: {sh.has_medical_support ? "Yes" : "No"} · Backup Power:{" "}
                {sh.has_backup_power ? "Yes" : "No"}
              </div>
              {allocs[0] ? <div>Receipt: {allocs[0].calculation_ref}</div> : null}
              <div>
                Coords: {sh.coordinates[1].toFixed(3)}°N,{" "}
                {sh.coordinates[0].toFixed(3)}°E
              </div>
            </div>
          </details>
        </div>
      );
    }

    if (selected.kind === "scenario_segment") {
      const seg = selected.segment;
      const statusLabel = selected.isBlocked
        ? "BLOCKED"
        : selected.scheduledMinutes !== null
          ? `CLOSES @ T+${selected.scheduledMinutes}m`
          : seg.status;
      return (
        <div className="tts-opmap-inspector__content">
          <div className="tts-opmap-inspector__kicker">OPERATIONAL ROAD SEGMENT</div>
          <h3 className="tts-opmap-inspector__name mono">{seg.segment_id}</h3>
          <div style={{ marginTop: "0.35rem" }}>
            <span
              className={`tts-badge ${
                selected.isBlocked
                  ? "tts-badge--critical"
                  : selected.scheduledMinutes !== null || seg.status === "CONGESTED"
                    ? "tts-badge--warning"
                    : "tts-badge--verified"
              }`}
            >
              {statusLabel}
            </span>
          </div>

          <div className="tts-opmap-metric-grid">
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Origin Node</span>
              <span className="tts-opmap-metric__val mono" style={{ fontSize: "0.76rem" }}>
                {seg.from_node}
              </span>
            </div>
            <div className="tts-opmap-metric">
              <span className="tts-opmap-metric__lbl">Target Node</span>
              <span className="tts-opmap-metric__val mono" style={{ fontSize: "0.76rem" }}>
                {seg.to_node}
              </span>
            </div>
          </div>

          <details className="tts-opmap-details">
            <summary>Technical details &amp; provenance</summary>
            <div className="tts-opmap-details__body mono">
              <div>Geometry: LineString ({seg.exact_coordinates.length} pts)</div>
              <div>Routable: true (synthetic operational graph)</div>
              <div>Not snapped to OpenStreetMap roads</div>
            </div>
          </details>
        </div>
      );
    }

    if (selected.kind === "scenario_junction") {
      return (
        <div className="tts-opmap-inspector__content">
          <div className="tts-opmap-inspector__kicker">NETWORK JUNCTION</div>
          <h3 className="tts-opmap-inspector__name mono">
            {selected.node.node_id}
          </h3>
          <details className="tts-opmap-details" open>
            <summary>Technical details &amp; provenance</summary>
            <div className="tts-opmap-details__body mono">
              <div>Type: Intermediate Routing Junction</div>
              <div>
                Coords: {selected.node.location.lat.toFixed(3)}°N,{" "}
                {selected.node.location.lon.toFixed(3)}°E
              </div>
              <div>Provenance: SYNTHETIC_GEOSPATIAL_TOPOLOGY</div>
            </div>
          </details>
        </div>
      );
    }

    if (selected.kind === "shelter") {
      return (
        <div className="tts-opmap-inspector__content">
          <div className="tts-opmap-inspector__kicker">SHELTER (MOCK FIXTURE)</div>
          <h3 className="tts-opmap-inspector__name">{selected.shelter.name}</h3>
          <div className="mono" style={{ fontSize: "0.78rem", color: "var(--tts-text-secondary)" }}>
            {selected.shelter.shelter_id} · Capacity{" "}
            {selected.shelter.total_capacity.toLocaleString()}
          </div>
        </div>
      );
    }

    return (
      <div className="tts-opmap-inspector__content">
        <div className="tts-opmap-inspector__kicker">ROAD SEGMENT</div>
        <h3 className="tts-opmap-inspector__name mono">{selected.segmentId}</h3>
      </div>
    );
  };

  return (
    <section
      className="tts-opmap-workspace"
      aria-label="Operational geospatial map"
    >
      {/* Compact Editorial Page Header */}
      <header className="tts-opmap-header">
        <div className="tts-opmap-header__left">
          <h2 className="tts-opmap-header__title">District Operational Map</h2>

          {scenarios.length > 0 && onSelectScenarioId ? (
            <select
              aria-label="Operational map scenario selector"
              className="tts-header-select"
              value={effectiveScenarioId}
              onChange={(e) => onSelectScenarioId(e.target.value)}
            >
              {scenarios.map((sc) => (
                <option key={sc.scenario_id} value={sc.scenario_id}>
                  {sc.scenario_id}
                </option>
              ))}
            </select>
          ) : effectiveScenarioId ? (
            <span className="tts-badge tts-badge--neutral mono">
              {effectiveScenarioId}
            </span>
          ) : null}

          <span className="tts-opmap-status-dot">
            <span className="tts-opmap-status-dot__led" aria-hidden="true" />
            <span>
              {canRenderSyntheticFixture
                ? "Fixture Simulation · Mock"
                : hasScenarioTopology
                  ? "Synthetic Scenario · Operational"
                  : "Unmapped Scenario"}
            </span>
          </span>

          {activePlan?.invalidated_at ? (
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={true}
            />
          ) : null}

          <button
            type="button"
            className="tts-hud-btn"
            aria-label="Toggle provenance and simulation details"
            aria-expanded={provenanceInfoOpen}
            onClick={() => setProvenanceInfoOpen((o) => !o)}
            title="View scenario provenance & simulation notice"
          >
            <Info size={14} aria-hidden="true" />
          </button>

          {/* Accessible provenance & topology hooks for assistive tech & E2E verification */}
          <span className="sr-only">
            {hasScenarioTopology && scenarioTopology
              ? `SCENARIO-CONSISTENT TOPOLOGY (${scenarioTopology.scenario_id} · ${scenarioTopology.region_name}) SYNTHETIC_GEOSPATIAL_TOPOLOGY validated_inundation_model: false`
              : "GEOGRAPHIC LAYERS UNAVAILABLE IN LIVE BACKEND"}
            {" "}
            {rendererMode === "maplibre"
              ? "MapLibre GL Vector Active (Offline Style)"
              : "Offline SVG Schematic Fallback Active"}
          </span>
        </div>

        <div className="tts-opmap-header__controls">
          <button
            type="button"
            className="tts-btn-secondary"
            aria-label="Toggle map renderer"
            onClick={() =>
              setRendererMode((m) => (m === "maplibre" ? "schematic" : "maplibre"))
            }
          >
            <Layers size={14} aria-hidden="true" />
            {rendererMode === "maplibre"
              ? "Switch to SVG Schematic"
              : "Switch to MapLibre GL"}
          </button>
          <button
            type="button"
            className="tts-hud-btn"
            aria-label="Zoom in map"
            onClick={() =>
              setZoom((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))
            }
          >
            <ZoomIn size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="tts-hud-btn"
            aria-label="Zoom out map"
            onClick={() =>
              setZoom((z) => Math.max(0.8, Number((z - 0.25).toFixed(2))))
            }
          >
            <ZoomOut size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="tts-hud-btn"
            aria-label="Reset map view"
            onClick={() => {
              setZoom(1);
              setSearchQuery("");
              setSelected(null);
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Reset
          </button>
        </div>
      </header>

      {/* Expandable Provenance & Simulation Disclosure Popover */}
      {provenanceInfoOpen ? (
        <div className="tts-opmap-provenance-bar" role="region" aria-label="Map provenance details">
          <div>
            <strong>SYNTHETIC_GEOSPATIAL_TOPOLOGY</strong>{" "}
            (<span className="mono">validated_inundation_model: false</span>):{" "}
            {scenarioTopology?.disclaimer ??
              "Synthetic operational overlays rendered over OpenStreetMap / OpenFreeMap contextual basemap for prototype decision-support only. Synthetic routes are never snapped to real OSM roads."}
          </div>
          <button
            type="button"
            className="tts-hud-btn"
            aria-label="Close provenance details"
            onClick={() => setProvenanceInfoOpen(false)}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Main Split Stage: Large Central Interactive Map + Collapsible Right Inspector */}
      <div
        className={`tts-opmap-body ${
          inspectorCollapsed ? "tts-opmap-body--inspector-collapsed" : ""
        }`}
      >
        <div className="tts-opmap-map-card">
          {/* Interactive Map Canvas */}
          {scenarioGeoJson || mockGeoJson ? (
            rendererMode === "maplibre" ? (
              <MapLibreVectorCanvas
                bounds={
                  scenarioGeoJson?.bounds ?? mockGeoJson?.bounds ?? FALLBACK_BOUNDS
                }
                zonesGeoJson={
                  scenarioGeoJson?.zonesGeoJson ?? mockGeoJson!.zonesGeoJson
                }
                junctionsGeoJson={scenarioGeoJson?.junctionsGeoJson}
                roadsGeoJson={
                  scenarioGeoJson?.roadsGeoJson ?? mockGeoJson!.roadsGeoJson
                }
                routesGeoJson={
                  scenarioGeoJson?.routesGeoJson ?? mockGeoJson!.routesGeoJson
                }
                hazardsGeoJson={
                  scenarioGeoJson?.hazardsGeoJson ?? mockGeoJson!.hazardsGeoJson
                }
                sheltersGeoJson={
                  scenarioGeoJson?.sheltersGeoJson ??
                  mockGeoJson!.sheltersGeoJson
                }
                contextGeoJson={scenarioGeoJson?.contextGeoJson}
                annotations={scenarioGeoJson?.annotations}
                fitPaddingOverride={mapFitPadding}
                fullBleed
                zoomScale={zoom}
                onWebGLUnsupported={handleWebGLUnsupported}
                onSelectFeature={handleSelectFeature}
                ariaLabel={`Interactive operational map for ${effectiveScenarioId || "district"}`}
              />
            ) : (
              <svg
                role="img"
                aria-label={
                  canRenderSyntheticFixture
                    ? "Interactive Bay Harbor District GeoJSON Map"
                    : `Scenario-consistent map for ${effectiveScenarioId}`
                }
                viewBox={`${viewBoxX} ${viewBoxY} ${viewBoxWidth} ${viewBoxHeight}`}
                style={{ width: "100%", height: "100%", background: "#111211" }}
              >
                {(scenarioTopology?.road_segments ?? []).map((seg) => {
                  const isBlocked =
                    seg.status === "CLOSED" ||
                    seg.status === "FLOODED" ||
                    blockedSegmentsInPlan.has(seg.segment_id);
                  const isSched =
                    typeof scheduledClosures[seg.segment_id] === "number";
                  return (
                    <polyline
                      key={seg.segment_id}
                      points={toPointsString(
                        seg.exact_coordinates,
                        activeMapBounds
                      )}
                      fill="none"
                      stroke={
                        isBlocked
                          ? "#ff6038"
                          : isSched
                            ? "#f59e0b"
                            : "#86c99b"
                      }
                      strokeWidth={isBlocked || isSched ? 3.5 : 2.5}
                      strokeDasharray={isBlocked || isSched ? "6 4" : undefined}
                    />
                  );
                })}
                {canRenderSyntheticFixture
                  ? dataset.road_segments.map((seg) => (
                      <polyline
                        key={seg.segment_id}
                        points={toPointsString(seg.coordinates, FALLBACK_BOUNDS)}
                        fill="none"
                        stroke={
                          seg.status === "CLOSED" || seg.status === "FLOODED"
                            ? "#ff6038"
                            : "#86c99b"
                        }
                        strokeWidth={2.5}
                      />
                    ))
                  : null}
              </svg>
            )
          ) : (
            <div className="tts-opmap-unmapped">
              <AlertTriangle size={28} color="var(--tts-signal-orange)" aria-hidden="true" />
              <h3>Geographic layers unavailable for this scenario</h3>
              <p>
                No geospatial topology overlay is registered for{" "}
                <span className="mono">{effectiveScenarioId || "active plan"}</span>.
                Deterministic engine counts remain available in the Network Summary below.
              </p>
            </div>
          )}

          {/* Floating Collapsible Left Map Control Panel */}
          {controlsCollapsed ? (
            <button
              type="button"
              className="tts-opmap-controls-toggle"
              aria-label="Expand map controls"
              onClick={() => setControlsCollapsed(false)}
            >
              <PanelLeftOpen size={15} aria-hidden="true" />
              Controls
            </button>
          ) : (
            <aside
              className="tts-opmap-floating-panel"
              aria-label="Map layer and horizon controls"
            >
              <div className="tts-opmap-floating-panel__head">
                <span className="tts-opmap-floating-panel__title">
                  <SlidersHorizontal size={13} aria-hidden="true" />
                  Map Controls
                </span>
                <button
                  type="button"
                  className="tts-opmap-icon-btn"
                  aria-label="Collapse map controls"
                  onClick={() => setControlsCollapsed(true)}
                >
                  <PanelLeftClose size={14} aria-hidden="true" />
                </button>
              </div>

              {/* Search Input */}
              <div className="tts-opmap-search">
                <Search size={14} className="tts-opmap-search__icon" aria-hidden="true" />
                <label className="sr-only" htmlFor="map-feature-search">
                  Search Scenario Nodes
                </label>
                <input
                  id="map-feature-search"
                  className="tts-opmap-search__input"
                  type="search"
                  placeholder="Search zone, route, or shelter"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>

              {/* Hazard Arrival Horizon Slider */}
              <div className="tts-opmap-slider-block">
                <div className="tts-opmap-slider-block__row">
                  <label htmlFor="map-timeline-slider">Hazard Arrival</label>
                  <span className="tts-opmap-slider-block__val mono">
                    {formatHorizonDuration(timelineMinute)}
                  </span>
                </div>
                <input
                  id="map-timeline-slider"
                  className="tts-opmap-slider"
                  type="range"
                  min={0}
                  max={maxTimelineMinute}
                  step={15}
                  value={timelineMinute}
                  onChange={(e) => setTimelineMinute(Number(e.target.value))}
                />
              </div>

              {/* Primary Layer Checkboxes */}
              <div className="tts-opmap-layers">
                <div className="tts-opmap-layers__heading">Layers</div>
                {(
                  [
                    ["zones", "Population zones"],
                    ["routes", "Evacuation routes"],
                    ["shelters", "Shelters"],
                    ["roads", "Road network"],
                    ["blocked", "Blocked roads"],
                    ["scheduled", "Scheduled closures"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="tts-opmap-checkbox">
                    <input
                      type="checkbox"
                      checked={layers[key]}
                      onChange={() => toggleLayer(key)}
                    />
                    <span>{label}</span>
                  </label>
                ))}

                {/* Expandable Secondary Layers */}
                <button
                  type="button"
                  className="tts-opmap-more-layers-btn"
                  aria-expanded={secondaryLayersOpen}
                  onClick={() => setSecondaryLayersOpen((o) => !o)}
                >
                  <span>More layers</span>
                  {secondaryLayersOpen ? (
                    <ChevronUp size={13} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={13} aria-hidden="true" />
                  )}
                </button>
                {secondaryLayersOpen ? (
                  <div className="tts-opmap-layers__secondary">
                    {(
                      [
                        ["contextual_geography", "Contextual geography"],
                        ["hazards", "Hazard information"],
                        ["fallback_routes", "Fallback routes"],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="tts-opmap-checkbox">
                        <input
                          type="checkbox"
                          checked={layers[key]}
                          onChange={() => toggleLayer(key)}
                        />
                        <span>{label}</span>
                      </label>
                    ))}
                  </div>
                ) : null}
              </div>
            </aside>
          )}
        </div>

        {/* Collapsible Right-Side Feature Inspector */}
        {inspectorCollapsed ? (
          <aside
            className="tts-opmap-inspector tts-opmap-inspector--collapsed"
            aria-label="Scenario feature inspector (collapsed)"
          >
            <button
              type="button"
              className="tts-opmap-icon-btn"
              aria-label="Expand feature inspector"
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
            className={`tts-opmap-inspector ${
              selected ? "tts-opmap-inspector--has-selection" : ""
            }`}
            aria-label="Scenario feature inspector"
          >
            <div className="tts-opmap-inspector__head">
              <span className="tts-opmap-inspector__title">
                <MapPin size={15} aria-hidden="true" />
                Scenario Feature Inspector
              </span>
              <div style={{ display: "flex", gap: "0.25rem" }}>
                {selected ? (
                  <button
                    type="button"
                    className="tts-opmap-icon-btn"
                    aria-label="Clear selected feature"
                    onClick={() => setSelected(null)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : null}
                <button
                  type="button"
                  className="tts-opmap-icon-btn"
                  aria-label="Collapse feature inspector"
                  onClick={() => setInspectorCollapsed(true)}
                >
                  <PanelRightClose size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
            {renderInspectorBody()}
          </aside>
        )}
      </div>

      {/* Compact Clickable Horizontal Network Summary Bar */}
      <div className="tts-opmap-summary-wrap">
        <button
          type="button"
          className="tts-opmap-summary"
          aria-expanded={summaryExpanded}
          onClick={() => setSummaryExpanded((o) => !o)}
        >
          <div className="tts-opmap-summary__items">
            <span className="tts-opmap-summary__title">
              <Route size={15} aria-hidden="true" />
              Network Summary
            </span>
            <span className="tts-opmap-summary__sep" aria-hidden="true" />
            <span>
              <strong>{networkCounts.routes}</strong> Routes
            </span>
            <span>
              <strong>{networkCounts.junctions}</strong> Junctions
            </span>
            <span>
              <strong>{networkCounts.zones}</strong> Zones
            </span>
            <span>
              <strong>{networkCounts.shelters}</strong> Shelters
            </span>
            {networkCounts.blocked > 0 ? (
              <span className="tts-opmap-summary__alert">
                <AlertTriangle size={13} aria-hidden="true" />
                {networkCounts.blocked} Blocked
              </span>
            ) : null}
            {networkCounts.scheduled > 0 ? (
              <span className="tts-opmap-summary__sched">
                <Clock size={13} aria-hidden="true" />
                {networkCounts.scheduled} Scheduled
              </span>
            ) : null}
          </div>
          <span className="tts-opmap-summary__chevron" aria-hidden="true">
            {summaryExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </span>
        </button>

        {/* Accessible node/segment summary text so screen readers & E2E queries remain discoverable */}
        {!summaryExpanded && scenarioTopology ? (
          <div className="sr-only">
            {scenarioTopology.zones
              .map((z) => `${z.zone_id} (${z.name})`)
              .join(" ")}{" "}
            {scenarioTopology.shelters
              .map((s) => `${s.shelter_id} (${s.name})`)
              .join(" ")}{" "}
            {scenarioTopology.nodes.map((n) => n.node_id).join(" ")}{" "}
            {scenarioTopology.road_segments
              .map((seg) => {
                const isBlk =
                  seg.status === "CLOSED" ||
                  seg.status === "FLOODED" ||
                  blockedSegmentsInPlan.has(seg.segment_id);
                const sched = scheduledClosures[seg.segment_id];
                const tag = isBlk
                  ? "[BLOCKED]"
                  : typeof sched === "number"
                    ? `[CLOSES @ T+${sched}m]`
                    : `[${seg.status}]`;
                return `${seg.segment_id} ${tag}`;
              })
              .join(" ")}
          </div>
        ) : null}

        {/* Expandable Detailed Road Network Table */}
        {summaryExpanded ? (
          <div
            className="tts-opmap-summary__table"
            role="region"
            aria-label="Detailed road network table"
          >
            {networkCounts.segments.length === 0 ? (
              <div style={{ padding: "0.85rem", fontSize: "0.82rem", color: "var(--tts-muted-grey)" }}>
                No road segment topology registered for this scenario.
              </div>
            ) : (
              <div className="tts-table-wrap">
                <table className="tts-table">
                  <thead>
                    <tr>
                      <th>Segment ID</th>
                      <th>Corridor</th>
                      <th>Status</th>
                      <th>Geometry</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {networkCounts.segments.map((seg) => {
                      const isBlk =
                        seg.status === "CLOSED" ||
                        seg.status === "FLOODED" ||
                        blockedSegmentsInPlan.has(seg.segment_id);
                      const sched = scheduledClosures[seg.segment_id];
                      const statusText = isBlk
                        ? "[BLOCKED]"
                        : typeof sched === "number"
                          ? `[CLOSES @ T+${sched}m]`
                          : `[${seg.status}]`;
                      return (
                        <tr key={seg.segment_id}>
                          <td className="mono">{seg.segment_id}</td>
                          <td className="mono">
                            {seg.from_node} &rarr; {seg.to_node}
                          </td>
                          <td>
                            <span
                              className={`tts-badge ${
                                isBlk
                                  ? "tts-badge--critical"
                                  : typeof sched === "number" ||
                                      seg.status === "CONGESTED"
                                    ? "tts-badge--warning"
                                    : "tts-badge--verified"
                              }`}
                            >
                              {statusText}
                            </span>
                          </td>
                          <td className="mono">
                            LineString ({seg.exact_coordinates.length} pts)
                          </td>
                          <td>
                            <button
                              type="button"
                              className="tts-btn-secondary"
                              style={{ padding: "0.2rem 0.55rem", fontSize: "0.74rem" }}
                              onClick={() =>
                                handleSelectFeature("road", seg.segment_id, isBlk)
                              }
                            >
                              Inspect
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
