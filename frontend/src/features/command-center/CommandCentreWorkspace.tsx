import {
  AlertTriangle,
  Clock,
  FileSearch,
  Layers,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/StatePanels";
import {
  getScenarioTopology,
  resolveRoutePolyline,
} from "../../fixtures/scenarioTopologies";
import type { QueuedFieldReport } from "../../offline/indexedDbStore";
import type { OfflineShellReadiness } from "../../offline/serviceWorkerRegistration";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  ExecutionStatusResponse,
  OperationalEventRecord,
  ProviderType,
  ScenarioMetadata,
  ScenarioRunRequest,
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
} from "../operations-map/MapLibreVectorCanvas";

function buildGeodesicCirclePolygon(
  centerLon: number,
  centerLat: number,
  radiusKm: number,
  steps = 64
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
import { ChiefExecutionRail } from "./ChiefExecutionRail";
import { PlanPreviewPanel } from "./PlanPreviewPanel";
import { ScenarioLauncher } from "./ScenarioLauncher";

export interface CommandCentreWorkspaceProps {
  scenarios: ScenarioMetadata[];
  providerFilter: ProviderType | "ALL";
  onChangeProviderFilter: (value: ProviderType | "ALL") => void;
  selectedScenarioId: string;
  onSelectScenarioId: (scenarioId: string) => void;
  requestedBy: string;
  onChangeRequestedBy: (value: string) => void;
  severityMultiplier: number;
  onChangeSeverityMultiplier: (value: number) => void;
  safetyBufferMinutes: number;
  onChangeSafetyBufferMinutes: (value: number) => void;
  blockedSegments: string[];
  onToggleBlockedSegment: (segmentId: string) => void;
  segmentClosureTimes: Record<string, number>;
  onChangeSegmentClosureTime: (
    segmentId: string,
    closureMinutes: number | null
  ) => void;
  onApplyDemoPreset: (preset: {
    scenarioId: string;
    severityMultiplier: number;
    safetyBufferMinutes?: number;
    blockedSegments: string[];
    segmentClosureTimes?: Record<string, number>;
  }) => void;
  isLoadingCatalog: boolean;
  isRunningScenario: boolean;
  error: { code?: string; message: string } | null;
  onReloadCatalog: () => void;
  onLaunchScenario: (request: ScenarioRunRequest) => void;
  activePlan: EvacuationPlanResponse | null;
  previousPlan: EvacuationPlanResponse | null;
  executionStatus: ExecutionStatusResponse | null;
  operationalEvents: OperationalEventRecord[];
  activeExecutionId: string | null;
  dataset: DistrictMapDataset | null;
  isMockMode: boolean;
  isOnline: boolean;
  offlineShellStatus: OfflineShellReadiness | null;
  hasValidCachedPlan: boolean;
  onEnqueueReport: (
    report: Omit<
      QueuedFieldReport,
      | "sync_status"
      | "verification_state"
      | "created_at"
      | "last_attempt_at"
      | "conflict_reason"
    >
  ) => void;
}

type ActiveDrawer = "schedule" | "report" | "evidence" | null;

/**
 * UI-01 Immersive Map-First District Command Centre.
 * - Full-bleed Carbon monochrome MapLibre GL surface (truthful unavailable notice when unmapped).
 * - Oversized Swiss editorial metrics bound strictly to authoritative plan state.
 * - Narrow right-side CHIEF execution graph with expandable real evidence nodes.
 * - Slim bottom incident command strip with contextual drawers.
 */
export function CommandCentreWorkspace({
  scenarios,
  providerFilter,
  onChangeProviderFilter,
  selectedScenarioId,
  onSelectScenarioId,
  requestedBy,
  onChangeRequestedBy,
  severityMultiplier,
  onChangeSeverityMultiplier,
  safetyBufferMinutes,
  onChangeSafetyBufferMinutes,
  blockedSegments,
  onToggleBlockedSegment,
  segmentClosureTimes,
  onChangeSegmentClosureTime,
  onApplyDemoPreset,
  isLoadingCatalog,
  isRunningScenario,
  error,
  onReloadCatalog,
  onLaunchScenario,
  activePlan,
  previousPlan,
  executionStatus,
  operationalEvents,
  activeExecutionId,
  dataset,
  isMockMode,
  isOnline,
  offlineShellStatus,
  hasValidCachedPlan,
  onEnqueueReport,
}: CommandCentreWorkspaceProps) {
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>(null);
  const [chiefCollapsed, setChiefCollapsed] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [rendererMode, setRendererMode] = useState<"maplibre" | "schematic">(
    () => (isWebGLSupported() ? "maplibre" : "schematic")
  );
  const [layers, setLayers] = useState({
    zones: true,
    hazards: true,
    roads: true,
    blocked: true,
    routes: true,
    shelters: true,
  });
  const [selectedFeatureInfo, setSelectedFeatureInfo] = useState<string | null>(
    null
  );

  // Quick Report Blocked Road Drawer form state
  const [reportTargetId, setReportTargetId] = useState("SEG-ESTUARY-BRIDGE-5");
  const [reportSummary, setReportSummary] = useState("");
  const [reportSubmittedMsg, setReportSubmittedMsg] = useState<string | null>(
    null
  );

  const handleWebGLUnsupported = useCallback(() => {
    setRendererMode("schematic");
  }, []);

  const effectiveScenarioId = activePlan?.scenario_id ?? selectedScenarioId;
  const scenarioTopology = useMemo(
    () => getScenarioTopology(effectiveScenarioId),
    [effectiveScenarioId]
  );

  useEffect(() => {
    if (scenarioTopology && scenarioTopology.road_segments.length > 0) {
      setReportTargetId((prev) =>
        scenarioTopology.road_segments.some((s) => s.segment_id === prev)
          ? prev
          : scenarioTopology.road_segments[0].segment_id
      );
    }
  }, [scenarioTopology]);

  // Authoritative metrics derived exclusively from activePlan (never fabricated)
  const metrics = useMemo(() => {
    if (!activePlan) {
      return {
        hasPlan: false,
        populationAtRisk: null as number | null,
        feasibleAssigned: null as number | null,
        unresolved: null as number | null,
        safetyPassed: null as boolean | null,
        infeasibleZoneCount: 0,
      };
    }
    const feasibleAssigned = activePlan.shelter_allocations.reduce(
      (sum, a) => sum + a.assigned_population,
      0
    );
    const unresolved = activePlan.shelter_allocations.reduce(
      (sum, a) => sum + a.unassigned_overflow,
      0
    );
    const populationAtRisk = feasibleAssigned + unresolved;
    const infeasibleZoneCount = activePlan.zone_tts_results.filter(
      (z) =>
        evaluateZoneTimingSemantics(
          z,
          activePlan.route_assessments,
          activePlan.shelter_allocations,
          activePlan.division_assessments
        ).isInfeasible
    ).length;

    return {
      hasPlan: true,
      populationAtRisk,
      feasibleAssigned,
      unresolved,
      safetyPassed: activePlan.safety_verification.passed,
      infeasibleZoneCount,
    };
  }, [activePlan]);

  // Build Carbon Monochrome GeoJSON strictly from authoritative scenario topology & plan
  const mapGeoJson = useMemo(() => {
    if (!scenarioTopology) return null;

    const blockedSet = new Set<string>([
      ...blockedSegments,
      ...(activePlan?.route_assessments ?? []).flatMap((r) => r.blocked_segments),
    ]);
    const recommendedIds = new Set(
      (activePlan?.zone_tts_results ?? [])
        .filter(
          (z) =>
            z.evacuation_feasible !== false &&
            z.recommended_route_id !== null &&
            z.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED"
        )
        .map((z) => z.recommended_route_id!)
    );

    const shelterUtilMap = new Map<string, number>();
    if (activePlan) {
      for (const alloc of activePlan.shelter_allocations) {
        if (alloc.shelter_id === "NONE") continue;
        const pct = Math.min(100, Math.round(alloc.utilization_ratio * 100));
        shelterUtilMap.set(
          alloc.shelter_id,
          Math.max(shelterUtilMap.get(alloc.shelter_id) ?? 0, pct)
        );
      }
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
              highlighted: false,
            },
          };
        })
        : [],
    };

    const junctionsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.roads
        ? scenarioTopology.nodes
          .filter((n) => n.node_type === "junction")
          .map((j) => ({
            type: "Feature",
            geometry: {
              type: "Point",
              coordinates: [j.location.lon, j.location.lat],
            },
            properties: { id: j.node_id, highlighted: false },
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
            blockedSet.has(s.segment_id);
          const isScheduled =
            typeof segmentClosureTimes[s.segment_id] === "number";
          if (isBlocked || isScheduled) return layers.blocked;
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
              blockedSet.has(s.segment_id),
            scheduled: typeof segmentClosureTimes[s.segment_id] === "number",
          },
        })),
    };

    const routesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features:
        layers.routes && activePlan
          ? activePlan.route_assessments
            .map((r) => {
              const coords = resolveRoutePolyline(
                scenarioTopology,
                r.segment_ids,
                r.zone_id,
                r.destination_shelter_id
              );
              if (coords.length < 2) return null;
              return {
                type: "Feature" as const,
                geometry: {
                  type: "LineString" as const,
                  coordinates: coords,
                },
                properties: {
                  id: r.route_id,
                  primary: recommendedIds.has(r.route_id),
                  available: r.is_available,
                },
              };
            })
            .filter((f): f is NonNullable<typeof f> => Boolean(f))
          : [],
    };

    const hazardsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.hazards
        ? scenarioTopology.hazard_timeline.map((spec) => {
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
            geometry: { type: "Polygon" as const, coordinates: polygonCoords },
            properties: {
              id: spec.zone_id,
              highRisk: infeasible || spec.severity_index >= 0.8,
              infeasible,
              severity: spec.severity_index,
            },
          };
        })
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
          id: `lbl-zone-${z.zone_id}`,
          kind: "zone",
          lon: z.centroid[0],
          lat: z.centroid[1],
          indexLabel: String(idx + 1).padStart(2, "0"),
          title: cleanZoneTitle,
          subtitle: `POP. ${z.population.toLocaleString()}`,
          secondary: sem
            ? sem.isTimingAvailable
              ? `${formatNullableMinutes(zTts?.time_to_safety_minutes ?? null)} (${sem.marginDisplayLabel})`
              : "UNAVAILABLE · SIP"
            : undefined,
          tone: sem?.isInfeasible ? "orange" : "neutral",
          offsetX: isEast ? 16 : -148,
          offsetY: isNorth ? -36 : 12,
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
          id: `lbl-shelter-${sh.shelter_id}`,
          kind: "shelter",
          lon: sh.coordinates[0],
          lat: sh.coordinates[1],
          title: shortName,
          subtitle: `CAP. ${sh.available_capacity.toLocaleString()}`,
          secondary: activePlan
            ? `AVAIL. ${remaining.toLocaleString()} (${util}%)`
            : "READY",
          tone: util >= 98 ? "orange" : "safe",
          offsetX: isEast ? 30 : -172,
          offsetY: -22,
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
          id: `lbl-route-${route.route_id}`,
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

    if (layers.blocked) {
      for (const seg of scenarioTopology.road_segments) {
        const isBlocked =
          seg.status === "CLOSED" ||
          seg.status === "FLOODED" ||
          blockedSet.has(seg.segment_id);
        const sched = segmentClosureTimes[seg.segment_id];
        if (!isBlocked && typeof sched !== "number") continue;
        const coords = seg.exact_coordinates;
        if (coords.length < 2) continue;
        const mid = coords[Math.floor(coords.length / 2)];
        annotations.push({
          id: `lbl-closure-${seg.segment_id}`,
          kind: isBlocked ? "blocked" : "scheduled",
          lon: mid[0],
          lat: mid[1],
          title: isBlocked ? "ROAD BLOCKED" : `CLOSES @ T+${sched}m`,
          subtitle: seg.segment_id,
          tone: isBlocked ? "orange" : "amber",
        });
      }
    }

    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: layers.shelters
        ? scenarioTopology.shelters.map((s) => ({
          type: "Feature",
          geometry: { type: "Point", coordinates: s.coordinates },
          properties: {
            id: s.shelter_id,
            shelter_kind: "HUMAN",
            utilization_pct: shelterUtilMap.get(s.shelter_id) ?? 0,
            highlighted: false,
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
      blockedSet,
      shelterUtilMap,
      annotations,
    };
  }, [
    scenarioTopology,
    activePlan,
    blockedSegments,
    segmentClosureTimes,
    layers,
  ]);

  const handleRecalculateNow = () => {
    const selectedMeta =
      scenarios.find((s) => s.scenario_id === selectedScenarioId) ??
      scenarios[0];
    if (!selectedMeta) return;
    const toggleable = scenarioTopology
      ? scenarioTopology.road_segments.map((s) => s.segment_id)
      : [];
    const sanitizedClosures: Record<string, number> = {};
    for (const segId of toggleable) {
      const val = segmentClosureTimes[segId];
      if (typeof val === "number" && Number.isFinite(val) && val >= 0) {
        sanitizedClosures[segId] = val;
      }
    }
    onLaunchScenario({
      scenario_id: selectedMeta.scenario_id,
      provider_type: selectedMeta.provider_type,
      requested_by: requestedBy.trim() || "eoc-analyst-01",
      severity_multiplier: severityMultiplier,
      blocked_road_segment_ids: blockedSegments,
      ...(Object.keys(sanitizedClosures).length > 0
        ? { segment_closure_times: sanitizedClosures }
        : {}),
      safety_buffer_minutes: safetyBufferMinutes,
    });
  };

  const handleQuickRoadReport = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!reportTargetId.trim() || !reportSummary.trim()) return;
    const submissionId = `CMD-ROAD-${reportTargetId.trim()}-${Date.now()}`;
    onEnqueueReport({
      client_submission_id: submissionId,
      scenario_id: effectiveScenarioId || undefined,
      category: "ROAD_CLOSURE",
      target_id: reportTargetId.trim(),
      summary: reportSummary.trim(),
      severity: "CRITICAL",
      submitted_by: requestedBy.trim() || "eoc-analyst-01",
    });
    setReportSubmittedMsg(
      isOnline
        ? `Submitted ${submissionId} (${reportTargetId.trim()}) to /api/v1/field-reports (awaiting official verification).`
        : `Queued ${submissionId} offline — will auto-sync upon reconnection.`
    );
    setReportSummary("");
  };

  const handleMapSelect = useCallback(
    (
      kind: "zone" | "shelter" | "road" | "junction",
      id: string,
      blocked?: boolean
    ) => {
      if (kind === "zone" && activePlan) {
        const z = activePlan.zone_tts_results.find((item) => item.zone_id === id);
        if (z) {
          const sem = evaluateZoneTimingSemantics(
            z,
            activePlan.route_assessments,
            activePlan.shelter_allocations,
            activePlan.division_assessments
          );
          setSelectedFeatureInfo(
            `${id}: ${z.evacuation_status} · TTS ${sem.totalTtsLabel} · Margin ${sem.marginDisplayLabel}`
          );
          return;
        }
      }
      if (kind === "road") {
        const sched = segmentClosureTimes[id];
        setSelectedFeatureInfo(
          `${id}: ${blocked
            ? "BLOCKED (CLOSED)"
            : typeof sched === "number"
              ? `SCHEDULED CLOSURE @ T+${sched}m`
              : "OPEN / SYNTHETIC CORRIDOR"
          }`
        );
        return;
      }
      setSelectedFeatureInfo(`${kind.toUpperCase()} · ${id}`);
    },
    [activePlan, segmentClosureTimes]
  );

  const hasDemoV3 = scenarios.some(
    (s) => s.scenario_id === "coastal-cyclone-demo-v3"
  );

  return (
    <div
      className={`tts-cmd-stage ${chiefCollapsed ? "tts-cmd-stage--chief-collapsed" : ""
        }`}
      aria-label="District Command Centre map-first workspace"
    >
      {/* Full-Bleed Map Viewport */}
      <div className="tts-cmd-map-viewport">
        {scenarioTopology && mapGeoJson ? (
          <div className="tts-cmd-map-canvas">
            {rendererMode === "maplibre" ? (
              <MapLibreVectorCanvas
                bounds={mapGeoJson.bounds}
                zonesGeoJson={mapGeoJson.zonesGeoJson}
                junctionsGeoJson={mapGeoJson.junctionsGeoJson}
                roadsGeoJson={mapGeoJson.roadsGeoJson}
                routesGeoJson={mapGeoJson.routesGeoJson}
                hazardsGeoJson={mapGeoJson.hazardsGeoJson}
                sheltersGeoJson={mapGeoJson.sheltersGeoJson}
                contextGeoJson={scenarioTopology.context_geojson}
                annotations={mapGeoJson.annotations}
                zoomScale={zoom}
                onWebGLUnsupported={handleWebGLUnsupported}
                onSelectFeature={handleMapSelect}
                fullBleed={true}
                ariaLabel={`Carbon monochrome operational map for ${scenarioTopology.scenario_id}`}
              />
            ) : (
              <svg
                viewBox="0 0 760 460"
                style={{ width: "100%", height: "100%", background: "#111211" }}
                role="img"
                aria-label={`Carbon schematic map for ${scenarioTopology.scenario_id}`}
              >
                {scenarioTopology.road_segments.map((seg) => {
                  const isBlocked = mapGeoJson.blockedSet.has(seg.segment_id);
                  const isSched =
                    typeof segmentClosureTimes[seg.segment_id] === "number";
                  const lonSpan = Math.max(
                    scenarioTopology.bounds.maxLon - scenarioTopology.bounds.minLon,
                    0.01
                  );
                  const latSpan = Math.max(
                    scenarioTopology.bounds.maxLat - scenarioTopology.bounds.minLat,
                    0.01
                  );
                  const pts = seg.exact_coordinates
                    .map(([lon, lat]) => {
                      const x =
                        ((lon - scenarioTopology.bounds.minLon) / lonSpan) * 680 +
                        40;
                      const y =
                        420 -
                        ((lat - scenarioTopology.bounds.minLat) / latSpan) * 380;
                      return `${x.toFixed(1)},${y.toFixed(1)}`;
                    })
                    .join(" ");
                  return (
                    <polyline
                      key={seg.segment_id}
                      points={pts}
                      fill="none"
                      stroke={isBlocked || isSched ? "#ff6038" : "#86c99b"}
                      strokeWidth={isBlocked || isSched ? 3 : 2.5}
                      strokeDasharray={isBlocked || isSched ? "6 4" : undefined}
                    />
                  );
                })}
              </svg>
            )}
          </div>
        ) : (
          <div
            style={{
              height: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              padding: "2rem",
            }}
          >
            <EmptyState
              title="GEOGRAPHIC LAYERS UNAVAILABLE IN LIVE BACKEND"
              description="No synthetic or backend geospatial overlay matches this scenario ID. Select a mapped scenario (coastal-cyclone-demo-v3, coastal-cyclone-hist-01, or flash-flood-sim-02) to inspect deterministic corridors."
            />
          </div>
        )}

        {/* Top Map HUD Controls */}
        <div className="tts-map-hud-top">
          <div className="tts-map-hud-group" role="toolbar" aria-label="Map controls">
            <button
              type="button"
              className="tts-hud-btn"
              aria-expanded={layersOpen}
              onClick={() => setLayersOpen((o) => !o)}
            >
              <Layers size={14} aria-hidden="true" />
              Layers
            </button>
            <button
              type="button"
              className="tts-hud-btn"
              aria-label="Zoom in map"
              onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))}
            >
              <ZoomIn size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="tts-hud-btn"
              aria-label="Zoom out map"
              onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.25).toFixed(2))))}
            >
              <ZoomOut size={14} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="tts-hud-btn"
              aria-label="Reset map view"
              onClick={() => {
                setZoom(1);
                setSelectedFeatureInfo(null);
              }}
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          </div>

          <div
            className="tts-map-hud-group"
            style={{ padding: "0.35rem 0.65rem", maxWidth: "460px" }}
          >
            <span className="mono" style={{ fontSize: "0.7rem", color: "var(--tts-text-secondary)" }}>
              {selectedFeatureInfo
                ? selectedFeatureInfo
                : scenarioTopology
                  ? `${scenarioTopology.scenario_id} · ${
                      scenarioTopology.total_geojson_feature_count
                        ? `GEOJSON (${scenarioTopology.total_geojson_feature_count} FEATURES · SYNTHETIC)`
                        : "SCHEMATIC ENVELOPE"
                    } · ${activePlan
                    ? `${activePlan.zone_tts_results.length} zones · ${activePlan.route_assessments.length} routes`
                    : "awaiting run"
                  }`
                  : "UNMAPPED SCENARIO"}
            </span>
          </div>
        </div>

        {/* Accessible Layer Toggle Popover */}
        {layersOpen ? (
          <div
            className="tts-map-layers-popover"
            role="region"
            aria-label="Map layer visibility"
          >
            <div className="tts-label" style={{ marginBottom: "0.2rem" }}>
              Map Layers
            </div>
            {(
              [
                ["zones", "Population Zones"],
                ["hazards", "Simulated Impact Horizons"],
                ["roads", "Road Network & Junctions"],
                ["blocked", "Blocked / Scheduled Closures"],
                ["routes", "Recommended Corridors"],
                ["shelters", "Shelters & Capacity Rings"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  fontSize: "0.78rem",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={layers[key]}
                  onChange={() =>
                    setLayers((prev) => ({ ...prev, [key]: !prev[key] }))
                  }
                />
                <span>{label}</span>
              </label>
            ))}
            <div
              className="mono"
              style={{
                fontSize: "0.66rem",
                color: "var(--tts-muted-grey)",
                marginTop: "0.35rem",
                borderTop: "1px solid var(--tts-border-subtle)",
                paddingTop: "0.35rem",
              }}
            >
              Synthetic coordinates (`validated_inundation_model: false`); not
              real-world flood contours.
            </div>
          </div>
        ) : null}

        {/* Active Plan Invalidated Overlay Alert */}
        {activePlan?.invalidated_at ? (
          <div
            className="tts-callout tts-callout--critical"
            role="alert"
            style={{
              position: "absolute",
              top: "3.75rem",
              right: "0.9rem",
              maxWidth: "380px",
              zIndex: 18,
            }}
          >
            <strong>PLAN WITHDRAWN ({activePlan.invalidated_at}):</strong>{" "}
            World state advanced; guidance withdrawn. Click{" "}
            <strong>Recalculate</strong> to generate a fresh plan.
          </div>
        ) : null}

        {/* Floating Corridor, Zone & Shelter Telemetry Callouts on Map Surface */}
        {activePlan && scenarioTopology ? (
          <div
            className="tts-map-telemetry-hud"
            aria-label="Live map corridor and shelter telemetry"
            style={
              activePlan.invalidated_at ? { top: "9.5rem" } : undefined
            }
          >
            <div
              style={{
                background: "rgba(17, 18, 17, 0.9)",
                border: "1px solid var(--tts-border-subtle)",
                padding: "0.55rem 0.7rem",
                display: "flex",
                flexDirection: "column",
                gap: "0.3rem",
              }}
            >
              <div className="tts-label" style={{ fontSize: "0.64rem" }}>
                ZONES &amp; CORRIDOR TIMING (ENG-03)
              </div>
              {activePlan.zone_tts_results.map((z) => {
                const sem = evaluateZoneTimingSemantics(
                  z,
                  activePlan.route_assessments,
                  activePlan.shelter_allocations,
                  activePlan.division_assessments
                );
                return (
                  <div
                    key={z.zone_id}
                    className="mono"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      fontSize: "0.7rem",
                      color: sem.isInfeasible
                        ? "var(--tts-signal-orange)"
                        : "var(--tts-safe-green)",
                    }}
                  >
                    <span>{z.zone_id}</span>
                    <span>
                      {sem.isTimingAvailable
                        ? `${formatNullableMinutes(z.time_to_safety_minutes)} (${sem.marginDisplayLabel})`
                        : "UNAVAILABLE / SIP"}
                    </span>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                background: "rgba(17, 18, 17, 0.9)",
                border: "1px solid var(--tts-border-subtle)",
                padding: "0.55rem 0.7rem",
                display: "flex",
                flexDirection: "column",
                gap: "0.28rem",
              }}
            >
              <div className="tts-label" style={{ fontSize: "0.64rem" }}>
                SHELTERS &amp; ROAD CLOSURES
              </div>
              {scenarioTopology.shelters.map((sh) => {
                const util = mapGeoJson?.shelterUtilMap.get(sh.shelter_id) ?? 0;
                return (
                  <div
                    key={sh.shelter_id}
                    className="mono"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      fontSize: "0.68rem",
                      color: "var(--tts-text-secondary)",
                    }}
                  >
                    <span>{sh.shelter_id}</span>
                    <span>
                      {util}% · cap {sh.available_capacity.toLocaleString()}
                    </span>
                  </div>
                );
              })}
              {scenarioTopology.road_segments
                .filter(
                  (seg) =>
                    mapGeoJson?.blockedSet.has(seg.segment_id) ||
                    typeof segmentClosureTimes[seg.segment_id] === "number"
                )
                .map((seg) => {
                  const isBlk = mapGeoJson?.blockedSet.has(seg.segment_id);
                  const sched = segmentClosureTimes[seg.segment_id];
                  return (
                    <div
                      key={seg.segment_id}
                      className="mono"
                      style={{
                        fontSize: "0.68rem",
                        color: "var(--tts-signal-orange)",
                      }}
                    >
                      {isBlk
                        ? `ROAD BLOCKED · ${seg.segment_id}`
                        : `CLOSES @ T+${sched}m · ${seg.segment_id}`}
                    </div>
                  );
                })}
            </div>
          </div>
        ) : null}

        {/* Quick Scenario Start Prompt when no activePlan loaded yet */}
        {!activePlan ? (
          <div
            style={{
              position: "absolute",
              top: "50%",
              left: "50%",
              transform: "translate(-50%, -50%)",
              background: "rgba(17, 18, 17, 0.92)",
              border: "1px solid var(--tts-border-strong)",
              padding: "1.1rem 1.35rem",
              maxWidth: "440px",
              zIndex: 14,
              display: "flex",
              flexDirection: "column",
              gap: "0.65rem",
            }}
          >
            <div className="mono" style={{ fontSize: "0.7rem", color: "var(--tts-signal-orange)", letterSpacing: "0.1em" }}>
              CHIEF DECISION-SUPPORT READY
            </div>
            <div style={{ fontSize: "0.88rem", color: "var(--tts-warm-white)" }}>
              Launch a calibrated scenario to compute deterministic hazard, route,
              shelter, and Time-to-Safety outputs.
            </div>
            <div className="tts-chip-group">
              {hasDemoV3 ? (
                <button
                  type="button"
                  className="tts-btn-primary"
                  disabled={isRunningScenario}
                  onClick={() => {
                    onApplyDemoPreset({
                      scenarioId: "coastal-cyclone-demo-v3",
                      severityMultiplier: 1.0,
                      safetyBufferMinutes: 10,
                      blockedSegments: [],
                      segmentClosureTimes: {},
                    });
                    const meta = scenarios.find(
                      (s) => s.scenario_id === "coastal-cyclone-demo-v3"
                    );
                    if (meta) {
                      onLaunchScenario({
                        scenario_id: meta.scenario_id,
                        provider_type: meta.provider_type,
                        requested_by: requestedBy.trim() || "eoc-analyst-01",
                        severity_multiplier: 1.0,
                        blocked_road_segment_ids: [],
                        safety_buffer_minutes: 10,
                      });
                    }
                  }}
                >
                  Run Demo V3 Baseline
                </button>
              ) : null}
              <button
                type="button"
                className="tts-btn-secondary"
                onClick={() => setActiveDrawer("schedule")}
              >
                Open Scenario &amp; Closure Controls
              </button>
            </div>
          </div>
        ) : null}

        {/* Oversized Editorial Metrics Overlay (Bottom-Left) */}
        <section
          className="tts-editorial-metrics"
          aria-label="Authoritative district metrics"
        >
          <div className="tts-editorial-metrics__row">
            <div className="tts-editorial-stat">
              <span className="tts-editorial-stat__index">01</span>
              <span className="tts-editorial-stat__value">
                {metrics.populationAtRisk !== null
                  ? metrics.populationAtRisk.toLocaleString()
                  : "—"}
              </span>
              <span className="tts-editorial-stat__label">
                POPULATION AT RISK
              </span>
              <span className="tts-editorial-stat__sub">
                {activePlan ? `${activePlan.zone_tts_results.length} zones` : "No active run"}
              </span>
            </div>

            <div className="tts-editorial-stat">
              <span className="tts-editorial-stat__index">02</span>
              <span className="tts-editorial-stat__value tts-editorial-stat__value--green">
                {metrics.feasibleAssigned !== null
                  ? metrics.feasibleAssigned.toLocaleString()
                  : "—"}
              </span>
              <span className="tts-editorial-stat__label">
                FEASIBLE ASSIGNMENTS
              </span>
              <span className="tts-editorial-stat__sub">
                ENG-04 capacity-bound
              </span>
            </div>

            <div className="tts-editorial-stat">
              <span className="tts-editorial-stat__index">03</span>
              <span
                className={`tts-editorial-stat__value ${(metrics.unresolved ?? 0) > 0
                    ? "tts-editorial-stat__value--orange"
                    : ""
                  }`}
              >
                {metrics.unresolved !== null
                  ? metrics.unresolved.toLocaleString()
                  : "—"}
              </span>
              <span className="tts-editorial-stat__label">UNRESOLVED</span>
              <span className="tts-editorial-stat__sub">
                {metrics.infeasibleZoneCount > 0
                  ? `${metrics.infeasibleZoneCount} zone(s) SIP`
                  : "0 isolated overflow"}
              </span>
            </div>

            <div className="tts-editorial-stat">
              <span className="tts-editorial-stat__index">04</span>
              <span
                className={`tts-editorial-stat__value ${metrics.safetyPassed === true
                    ? "tts-editorial-stat__value--green"
                    : metrics.safetyPassed === false
                      ? "tts-editorial-stat__value--orange"
                      : ""
                  }`}
              >
                {metrics.safetyPassed === true
                  ? "PASSED"
                  : metrics.safetyPassed === false
                    ? "BLOCKED"
                    : "—"}
              </span>
              <span className="tts-editorial-stat__label">
                SAFETY VERIFICATION
              </span>
              <span className="tts-editorial-stat__sub">
                {activePlan
                  ? activePlan.invalidated_at
                    ? "Approval: WITHDRAWN"
                    : `Approval: ${activePlan.lifecycle_status.replace(/_/g, " ")}`
                  : "AGT-07 non-overridable"}
                {(metrics.unresolved ?? 0) > 0
                  ? " · Partial feasibility"
                  : ""}
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Narrow Right-Side CHIEF Execution Graph Rail */}
      <ChiefExecutionRail
        activePlan={activePlan}
        executionStatus={executionStatus}
        operationalEvents={operationalEvents}
        activeExecutionId={activeExecutionId}
        isMockMode={isMockMode}
        collapsed={chiefCollapsed}
        onToggleCollapse={() => setChiefCollapsed((c) => !c)}
      />

      {/* Slim Bottom Incident Command Strip */}
      <div className="tts-cmd-bar" role="toolbar" aria-label="Incident command controls">
        <div className="tts-cmd-bar__actions">
          <button
            type="button"
            className="tts-cmd-action"
            aria-expanded={activeDrawer === "schedule"}
            onClick={() =>
              setActiveDrawer((d) => (d === "schedule" ? null : "schedule"))
            }
          >
            <Clock size={15} aria-hidden="true" />
            Schedule closure
          </button>

          <span className="tts-cmd-bar__sep" aria-hidden="true" />

          <button
            type="button"
            className="tts-cmd-action"
            aria-expanded={activeDrawer === "report"}
            onClick={() =>
              setActiveDrawer((d) => (d === "report" ? null : "report"))
            }
          >
            <ShieldAlert size={15} aria-hidden="true" />
            Report blocked road
          </button>

          <span className="tts-cmd-bar__sep" aria-hidden="true" />

          <button
            type="button"
            className="tts-cmd-action tts-cmd-action--primary"
            disabled={isRunningScenario || scenarios.length === 0}
            onClick={handleRecalculateNow}
          >
            <RefreshCw size={14} aria-hidden="true" />
            {isRunningScenario ? "Recalculating…" : "Recalculate"}
          </button>

          <span className="tts-cmd-bar__sep" aria-hidden="true" />

          <button
            type="button"
            className="tts-cmd-action"
            aria-expanded={activeDrawer === "evidence"}
            onClick={() =>
              setActiveDrawer((d) => (d === "evidence" ? null : "evidence"))
            }
          >
            <FileSearch size={15} aria-hidden="true" />
            Evidence
          </button>
        </div>

        <div className="tts-cmd-bar__status">
          <span>{isOnline ? "SYSTEM ONLINE" : "SYSTEM OFFLINE"}</span>
          <span>&middot;</span>
          <span>
            {offlineShellStatus?.ready && hasValidCachedPlan
              ? "OFFLINE-READY"
              : offlineShellStatus?.ready
                ? "SHELL CACHED"
                : isMockMode
                  ? "MOCK MODE"
                  : "ONLINE-ONLY"}
          </span>
        </div>
      </div>

      {/* Contextual Drawer 1: Schedule Closure & Scenario Configuration */}
      <Drawer
        open={activeDrawer === "schedule"}
        title="Schedule Closure & Scenario Configuration"
        subtitle="Canonical segment_closure_times & blocked_road_segment_ids"
        onClose={() => setActiveDrawer(null)}
      >
        <ScenarioLauncher
          scenarios={scenarios}
          providerFilter={providerFilter}
          onChangeProviderFilter={onChangeProviderFilter}
          selectedScenarioId={selectedScenarioId}
          onSelectScenarioId={onSelectScenarioId}
          requestedBy={requestedBy}
          onChangeRequestedBy={onChangeRequestedBy}
          severityMultiplier={severityMultiplier}
          onChangeSeverityMultiplier={onChangeSeverityMultiplier}
          safetyBufferMinutes={safetyBufferMinutes}
          onChangeSafetyBufferMinutes={onChangeSafetyBufferMinutes}
          blockedSegments={blockedSegments}
          onToggleBlockedSegment={onToggleBlockedSegment}
          segmentClosureTimes={segmentClosureTimes}
          onChangeSegmentClosureTime={onChangeSegmentClosureTime}
          onApplyDemoPreset={onApplyDemoPreset}
          isLoadingCatalog={isLoadingCatalog}
          isRunningScenario={isRunningScenario}
          error={error}
          onReloadCatalog={onReloadCatalog}
          onLaunchScenario={(req) => {
            onLaunchScenario(req);
            setActiveDrawer(null);
          }}
        />
      </Drawer>

      {/* Contextual Drawer 2: Report Blocked Road */}
      <Drawer
        open={activeDrawer === "report"}
        title="Report Blocked Road"
        subtitle="Submits idempotent ROAD_CLOSURE to /api/v1/field-reports"
        onClose={() => setActiveDrawer(null)}
      >
        <div className="tts-callout">
          <AlertTriangle size={14} aria-hidden="true" />{" "}
          <strong>Verification Gate:</strong> Submitted road closures enter as{" "}
          <span className="mono">PENDING_VERIFICATION</span> and never alter
          active routing until verified by an authorized official in Field
          Operations.
        </div>
        {reportSubmittedMsg ? (
          <div className="tts-callout tts-callout--verified" role="status">
            {reportSubmittedMsg}
          </div>
        ) : null}
        <form className="tts-stack" onSubmit={handleQuickRoadReport}>
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="cmd-report-seg-select">
              Road Segment Identifier
            </label>
            {scenarioTopology ? (
              <select
                id="cmd-report-seg-select"
                className="tts-select mono"
                value={reportTargetId}
                onChange={(e) => setReportTargetId(e.target.value)}
              >
                {scenarioTopology.road_segments.map((s) => (
                  <option key={s.segment_id} value={s.segment_id}>
                    {s.segment_id} ({s.from_node} → {s.to_node})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="cmd-report-seg-select"
                className="tts-input mono"
                type="text"
                value={reportTargetId}
                onChange={(e) => setReportTargetId(e.target.value)}
                required
              />
            )}
          </div>
          <div className="tts-form-group">
            <label className="tts-label" htmlFor="cmd-report-summary">
              Field Observation Summary
            </label>
            <textarea
              id="cmd-report-summary"
              className="tts-textarea"
              rows={3}
              placeholder="e.g. Approach bridge submerged by storm surge..."
              value={reportSummary}
              onChange={(e) => setReportSummary(e.target.value)}
              required
            />
          </div>
          <button type="submit" className="tts-btn-primary">
            Submit Road Closure Report
          </button>
        </form>
      </Drawer>

      {/* Contextual Drawer 3: Authoritative Technical Evidence & Before/After */}
      <Drawer
        open={activeDrawer === "evidence"}
        title="Operational Evidence & Recalculation Delta"
        subtitle={
          activePlan
            ? `${activePlan.plan_id} · ${activePlan.scenario_id}`
            : "Awaiting plan"
        }
        onClose={() => setActiveDrawer(null)}
      >
        <PlanPreviewPanel plan={activePlan} previousPlan={previousPlan} />

        {!isMockMode && operationalEvents.length > 0 ? (
          <section
            className="tts-panel tts-stack"
            aria-label="Persisted operational events preview"
          >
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
                  {operationalEvents.slice(0, 8).map((evt) => (
                    <tr key={evt.event_id}>
                      <td className="mono">{evt.event_type}</td>
                      <td className="mono">{evt.actor_id}</td>
                      <td className="mono">{evt.created_at}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {isMockMode && dataset ? (
          <div className="tts-callout">
            <strong>Mock Fixture Context:</strong>{" "}
            <span className="mono">{dataset.dataset_id}</span>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
