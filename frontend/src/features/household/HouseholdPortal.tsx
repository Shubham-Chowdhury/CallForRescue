import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Home,
  MapPin,
  Navigation,
  ShieldAlert,
  Trash2,
  Volume2,
  WifiOff,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import {
  LifecycleStatusBadge,
  ZoneStatusBadge,
} from "../../components/StatusBadge";
import {
  getScenarioTopology,
  resolveRoutePolyline,
} from "../../fixtures/scenarioTopologies";
import {
  isWebGLSupported,
  MapLibreVectorCanvas,
  type GeoJsonFeatureCollection,
} from "../operations-map/MapLibreVectorCanvas";
import {
  evaluateHouseholdGuidanceEligibility,
  isRecordExpired,
  verifyPackIntegrity,
  verifyPlanIntegrity,
  type ApprovedCommunicationArtifact,
  type CachedApprovedPlan,
  type OfflineVillagePack,
  type QueuedFieldReport,
} from "../../offline/indexedDbStore";
import type { OfflineShellReadiness } from "../../offline/serviceWorkerRegistration";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";
import {
  evaluateZoneTimingSemantics,
  formatNullableMinutes,
} from "../../utils/timingSemantics";

export interface HouseholdPortalProps {
  activePlan: EvacuationPlanResponse | null;
  livePlanRevision?: string | null;
  liveWorldStateVersion?: string | null;
  livePlanExpiresAt?: string | null;
  cachedPlan: CachedApprovedPlan | null;
  villagePacks: OfflineVillagePack[];
  approvedCommunications?: ApprovedCommunicationArtifact[];
  invalidatedPlanIds?: string[];
  latestWorldStateVersion?: string | null;
  offlineShellStatus?: OfflineShellReadiness | null;
  dataset: DistrictMapDataset | null;
  isMockMode: boolean;
  isOnline: boolean;
  onCacheApprovedPlan: () => void;
  onClearOfflineData: () => void;
  onSubmitAssistanceRequest: (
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

/**
 * CITIZEN Experience — Warm-White, High-Contrast Mobile Evacuation Guidance.
 * - Provides a Google Maps-style zone-to-shelter corridor preview and step-by-step
 *   evacuation timeline derived exclusively from existing approved plan data.
 * - Never claims household-level routing or live GPS turn-by-turn navigation.
 * - Enforces authoritative expiry, plan revision, world-state version, split-zone
 *   withholding, infeasible-zone withholding, and independently approved comms.
 */
export function HouseholdPortal({
  activePlan,
  livePlanRevision = null,
  liveWorldStateVersion = null,
  livePlanExpiresAt = null,
  cachedPlan,
  villagePacks,
  approvedCommunications = [],
  invalidatedPlanIds = [],
  latestWorldStateVersion = null,
  offlineShellStatus = null,
  dataset,
  isMockMode,
  isOnline,
  onCacheApprovedPlan,
  onClearOfflineData,
  onSubmitAssistanceRequest,
}: HouseholdPortalProps) {
  const availableZones = activePlan
    ? activePlan.zone_tts_results.map((z) => z.zone_id)
    : dataset
      ? dataset.zones.map((z) => z.zone_id)
      : cachedPlan
        ? cachedPlan.payload.zone_tts_results.map((z) => z.zone_id)
        : [];

  const [selectedZoneId, setSelectedZoneId] = useState<string>(
    availableZones[0] ?? ""
  );
  const [selectedHouseholdId, setSelectedHouseholdId] = useState<string>(
    dataset?.households[0]?.household_id ?? ""
  );
  const [language, setLanguage] = useState<"en" | "as" | "brx">("en");
  const [assistanceNote, setAssistanceNote] = useState<string>("");
  const [submittedConfirmation, setSubmittedConfirmation] = useState<
    string | null
  >(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [useMapLibrePreview, setUseMapLibrePreview] = useState<boolean>(() =>
    isWebGLSupported()
  );
  const handlePreviewWebGLFallback = useCallback(() => {
    setUseMapLibrePreview(false);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const selectedHousehold =
    isMockMode && dataset
      ? dataset.households.find(
          (h) => h.household_id === selectedHouseholdId
        ) ?? dataset.households[0]
      : undefined;

  const effectiveZoneId =
    selectedHousehold?.zone_id ??
    (availableZones.includes(selectedZoneId)
      ? selectedZoneId
      : availableZones[0]);

  const eligibility = evaluateHouseholdGuidanceEligibility({
    livePlan: activePlan,
    livePlanRevision,
    liveWorldStateVersion,
    livePlanExpiresAt,
    cachedPlan,
    zoneId: effectiveZoneId,
    invalidatedPlanIds,
    latestWorldStateVersion,
    now,
  });

  const liveCanCache =
    activePlan !== null &&
    activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
    activePlan.safety_verification.passed &&
    activePlan.official_approval?.decision === "APPROVE" &&
    !activePlan.invalidated_at &&
    Boolean(liveWorldStateVersion) &&
    Boolean(livePlanExpiresAt) &&
    !isRecordExpired(livePlanExpiresAt, now) &&
    !invalidatedPlanIds.includes(activePlan.plan_id);

  const matchingApprovedArtifact =
    eligibility.status === "ELIGIBLE" && eligibility.plan !== null
      ? approvedCommunications.find(
          (art) =>
            art.plan_id === eligibility.plan!.plan_id &&
            art.plan_revision === eligibility.planRevision &&
            art.world_state_version === eligibility.worldStateVersion &&
            art.language === language &&
            Boolean(art.approval_id) &&
            !isRecordExpired(art.expires_at, now)
        ) ?? null
      : null;

  const mockDraftPreview =
    isMockMode && dataset
      ? dataset.alert_drafts.find((d) => d.language === language) ?? null
      : null;

  const validPacks = villagePacks.filter(
    (pack) =>
      verifyPackIntegrity(pack) &&
      !isRecordExpired(pack.expires_at, now) &&
      !invalidatedPlanIds.includes(pack.bound_plan_id)
  );

  const hasValidCachedPlan =
    cachedPlan !== null &&
    verifyPlanIntegrity(cachedPlan) &&
    cachedPlan.approval_status === "APPROVED_FOR_PUBLICATION" &&
    !isRecordExpired(cachedPlan.expires_at, now) &&
    !invalidatedPlanIds.includes(cachedPlan.plan_id);

  const offlineReloadVerified =
    hasValidCachedPlan &&
    validPacks.length > 0 &&
    offlineShellStatus?.ready === true;

  // Compute Google Maps-style Zone-to-Shelter corridor SVG points from authoritative topology
  const routeVisual = useMemo(() => {
    if (
      eligibility.status !== "ELIGIBLE" ||
      !eligibility.plan ||
      !eligibility.assignedRoute
    ) {
      return null;
    }
    const topology = getScenarioTopology(eligibility.plan.scenario_id);
    const route = eligibility.assignedRoute;
    const rawCoords = topology
      ? resolveRoutePolyline(
          topology,
          route.segment_ids,
          route.zone_id,
          route.destination_shelter_id
        )
      : [];

    if (topology && rawCoords.length >= 2) {
      const lonSpan = Math.max(
        topology.bounds.maxLon - topology.bounds.minLon,
        0.01
      );
      const latSpan = Math.max(
        topology.bounds.maxLat - topology.bounds.minLat,
        0.01
      );
      const project = ([lon, lat]: [number, number]): [number, number] => [
        Number((((lon - topology.bounds.minLon) / lonSpan) * 460 + 50).toFixed(1)),
        Number((180 - ((lat - topology.bounds.minLat) / latSpan) * 140).toFixed(1)),
      ];
      const routePts = rawCoords.map(project);
      const bgRoads = topology.road_segments.map((seg) => ({
        id: seg.segment_id,
        points: seg.exact_coordinates.map(project).map((p) => p.join(",")).join(" "),
      }));
      const zoneNode = topology.zones.find((z) => z.zone_id === route.zone_id);
      const shelterNode = topology.shelters.find(
        (s) => s.shelter_id === route.destination_shelter_id
      );
      const mapGeoJson: {
        bounds: typeof topology.bounds;
        zonesGeoJson: GeoJsonFeatureCollection;
        roadsGeoJson: GeoJsonFeatureCollection;
        routesGeoJson: GeoJsonFeatureCollection;
        hazardsGeoJson: GeoJsonFeatureCollection;
        sheltersGeoJson: GeoJsonFeatureCollection;
        contextGeoJson?: GeoJsonFeatureCollection;
      } = {
        bounds: topology.bounds,
        zonesGeoJson: {
          type: "FeatureCollection",
          features: zoneNode
            ? [
                {
                  type: "Feature",
                  geometry: { type: "Point", coordinates: zoneNode.centroid },
                  properties: { id: zoneNode.zone_id, infeasible: false },
                },
              ]
            : [],
        },
        roadsGeoJson: {
          type: "FeatureCollection",
          features: topology.road_segments.map((seg) => ({
            type: "Feature",
            geometry: {
              type: "LineString",
              coordinates: seg.exact_coordinates,
            },
            properties: {
              id: seg.segment_id,
              blocked: seg.status === "CLOSED" || seg.status === "FLOODED",
              scheduled: false,
            },
          })),
        },
        routesGeoJson: {
          type: "FeatureCollection",
          features: [
            {
              type: "Feature",
              geometry: { type: "LineString", coordinates: rawCoords },
              properties: { id: route.route_id, primary: true, available: true },
            },
          ],
        },
        hazardsGeoJson: { type: "FeatureCollection", features: [] },
        sheltersGeoJson: {
          type: "FeatureCollection",
          features: shelterNode
            ? [
                {
                  type: "Feature",
                  geometry: { type: "Point", coordinates: shelterNode.coordinates },
                  properties: {
                    id: shelterNode.shelter_id,
                    utilization_pct: 50,
                  },
                },
              ]
            : [],
        },
        contextGeoJson: topology.context_geojson,
      };
      return {
        isMapped: true,
        bgRoads,
        routePts,
        polyline: routePts.map((p) => p.join(",")).join(" "),
        start: routePts[0],
        end: routePts[routePts.length - 1],
        mapGeoJson,
      };
    }

    // Schematic fallback when scenario topology is unmapped
    const fallbackPts: [number, number][] = [
      [68, 152],
      [210, 122],
      [355, 86],
      [490, 56],
    ];
    return {
      isMapped: false,
      bgRoads: [],
      routePts: fallbackPts,
      polyline: fallbackPts.map((p) => p.join(",")).join(" "),
      start: fallbackPts[0],
      end: fallbackPts[fallbackPts.length - 1],
      mapGeoJson: null,
    };
  }, [eligibility]);

  const zoneSemantics =
    eligibility.status === "ELIGIBLE" &&
    eligibility.zoneTts &&
    eligibility.plan
      ? evaluateZoneTimingSemantics(
          eligibility.zoneTts,
          eligibility.plan.route_assessments,
          eligibility.plan.shelter_allocations,
          eligibility.plan.division_assessments
        )
      : null;

  const handleAssistanceSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = selectedHousehold?.household_id ?? effectiveZoneId;
    if (!target || !assistanceNote.trim()) return;
    const submissionId = `HH-ASSIST-${target}-${Date.now()}`;
    const scenarioId =
      activePlan?.scenario_id ?? cachedPlan?.payload.scenario_id;
    onSubmitAssistanceRequest({
      client_submission_id: submissionId,
      scenario_id: scenarioId,
      category: "HOUSEHOLD_ASSISTANCE",
      target_id: target,
      summary: assistanceNote.trim(),
      severity: "WARNING",
      submitted_by: selectedHousehold?.household_id ?? `hh-zone-${target}`,
    });
    setSubmittedConfirmation(
      isOnline
        ? `Submitted/queued assistance request ${submissionId} (${target}) — awaiting server persistence & official verification.`
        : `Offline queued request ${submissionId} — will sync automatically upon reconnection.`
    );
    setAssistanceNote("");
  };

  return (
    <section
      className="tts-citizen-shell"
      aria-label="Household evacuation application"
    >
      {/* Citizen Warm-White Header Card */}
      <div className="tts-citizen-hero">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "0.75rem",
            flexWrap: "wrap",
          }}
        >
          <div>
            <div
              className="mono"
              style={{
                fontSize: "0.72rem",
                letterSpacing: "0.12em",
                textTransform: "uppercase",
                color: "#c83814",
                fontWeight: 600,
              }}
            >
              CITIZEN EVACUATION GUIDANCE · ZONE-LEVEL ONLY
            </div>
            <h2
              className="tts-citizen-hero__title"
              style={{ display: "flex", alignItems: "center", gap: "0.45rem", marginTop: "0.2rem" }}
            >
              <Home size={22} aria-hidden="true" />
              Household Evacuation Portal
            </h2>
            <div
              style={{
                fontSize: "0.84rem",
                color: "var(--tts-text-muted)",
                marginTop: "0.3rem",
              }}
            >
              Network:{" "}
              <strong style={{ color: isOnline ? "#1c643a" : "#c83814" }}>
                {isOnline ? "ONLINE" : "OFFLINE (CACHED MODE)"}
              </strong>{" "}
              &middot; Last Sync:{" "}
              <span className="mono">
                {eligibility.lastSyncedAt ?? "Not synced offline"}
              </span>
            </div>
          </div>

          <div className="tts-chip-group" role="group" aria-label="Guidance language">
            {(
              [
                ["en", "English"],
                ["as", "অসমীয়া"],
                ["brx", "बड़ो"],
              ] as const
            ).map(([code, label]) => (
              <button
                key={code}
                type="button"
                className="tts-chip"
                aria-pressed={language === code}
                onClick={() => setLanguage(code)}
                style={{ minHeight: "40px" }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Zone / Household Selector + Offline Save Actions */}
        <div className="tts-form-row" style={{ alignItems: "flex-end" }}>
          {isMockMode && dataset ? (
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="hh-portal-selector">
                Select Household Profile (Synthetic Mock Directory)
              </label>
              <select
                id="hh-portal-selector"
                className="tts-select"
                value={selectedHousehold?.household_id ?? ""}
                onChange={(event) => setSelectedHouseholdId(event.target.value)}
                style={{ minHeight: "46px", fontSize: "0.92rem" }}
              >
                {dataset.households.map((hh) => (
                  <option key={hh.household_id} value={hh.household_id}>
                    {hh.household_id} &mdash; {hh.village_name} ({hh.zone_id})
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="tts-form-group">
              <label className="tts-label" htmlFor="hh-zone-selector">
                Select Zone Assignment
              </label>
              <select
                id="hh-zone-selector"
                className="tts-select"
                value={effectiveZoneId ?? ""}
                onChange={(event) => setSelectedZoneId(event.target.value)}
                disabled={availableZones.length === 0}
                style={{ minHeight: "46px", fontSize: "0.95rem", fontWeight: 600 }}
              >
                {availableZones.length === 0 ? (
                  <option value="">No zones available</option>
                ) : (
                  availableZones.map((zId) => (
                    <option key={zId} value={zId}>
                      {zId}
                    </option>
                  ))
                )}
              </select>
            </div>
          )}

          <div
            style={{
              display: "flex",
              gap: "0.5rem",
              flexWrap: "wrap",
            }}
          >
            <button
              type="button"
              className="tts-btn-primary"
              disabled={!liveCanCache}
              onClick={onCacheApprovedPlan}
              style={{ minHeight: "46px" }}
            >
              <Download size={16} aria-hidden="true" />
              Save Approved Plan Offline
            </button>
            <button
              type="button"
              className="tts-btn-secondary"
              onClick={onClearOfflineData}
              style={{ minHeight: "46px" }}
            >
              <Trash2 size={15} aria-hidden="true" />
              Clear Local Cache
            </button>
          </div>
        </div>
      </div>

      {/* Offline & Scope Boundary Notice */}
      <div
        className={isOnline ? "tts-callout" : "tts-callout tts-callout--warning"}
        style={{ fontSize: "0.86rem", lineHeight: 1.5 }}
      >
        <WifiOff size={15} aria-hidden="true" />{" "}
        <strong>Offline &amp; Map Boundary Notice:</strong> Offline guidance
        cannot reflect environmental changes or server plan invalidations
        occurring after the last synchronization until reconnection. Public
        village packs exclude private household identifiers, and offline map
        tiles are not bundled.
      </div>

      {/* Explicit Status Guards (UNAVAILABLE / EXPIRED / INVALIDATED / UNKNOWN) */}
      {eligibility.status !== "ELIGIBLE" ? (
        eligibility.status === "UNKNOWN" ? (
          <EmptyState
            title="Guidance Status: UNKNOWN"
            description={eligibility.reason}
          />
        ) : (
          <div className="tts-citizen-route-card" role="alert">
            <div className="tts-citizen-route-banner tts-citizen-route-banner--alert">
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <ShieldAlert size={20} aria-hidden="true" />
                <strong>Guidance Status: {eligibility.status}</strong>
              </div>
              {activePlan ? (
                <LifecycleStatusBadge
                  status={activePlan.lifecycle_status}
                  invalidated={
                    Boolean(activePlan.invalidated_at) ||
                    eligibility.status === "INVALIDATED"
                  }
                />
              ) : null}
            </div>
            <div style={{ padding: "1.15rem", fontSize: "0.95rem", lineHeight: 1.55 }}>
              <p style={{ margin: 0, fontWeight: 500 }}>{eligibility.reason}</p>
              <p
                style={{
                  margin: "0.65rem 0 0",
                  fontSize: "0.84rem",
                  color: "var(--tts-text-muted)",
                }}
              >
                Zone evacuation route guidance is strictly withheld whenever a
                corridor is infeasible, expired, withdrawn, or unapproved. Follow
                local emergency officials and shelter-in-place instructions.
              </p>
            </div>
          </div>
        )
      ) : (
        <div className="tts-stack">
          {/* Google Maps-Style Zone-to-Shelter Route Display & Evacuation Timeline */}
          <div
            className="tts-citizen-route-card"
            aria-label="Approved zone-to-shelter evacuation route"
          >
            <div className="tts-citizen-route-banner">
              <div>
                <div
                  className="mono"
                  style={{ fontSize: "0.7rem", letterSpacing: "0.1em", opacity: 0.9 }}
                >
                  APPROVED ZONE-TO-SHELTER CORRIDOR · NOT HOUSEHOLD GPS NAVIGATION
                </div>
                <div
                  style={{
                    fontFamily: "var(--tts-font-display)",
                    fontSize: "1.2rem",
                    fontWeight: 700,
                    marginTop: "0.15rem",
                  }}
                >
                  {effectiveZoneId} &rarr;{" "}
                  {eligibility.assignedShelters[0]?.shelter_id ?? "Assigned Shelter"}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div
                  style={{
                    fontFamily: "var(--tts-font-display)",
                    fontSize: "1.45rem",
                    fontWeight: 700,
                    lineHeight: 1,
                  }}
                >
                  {formatNullableMinutes(
                    eligibility.zoneTts?.time_to_safety_minutes ?? null
                  )}
                </div>
                <div className="mono" style={{ fontSize: "0.72rem", opacity: 0.92 }}>
                  Margin:{" "}
                  {formatNullableMinutes(
                    eligibility.zoneTts?.safety_margin_minutes ?? null,
                    { signed: true }
                  )}
                </div>
              </div>
            </div>

            {/* Light-Mode Cartographic Corridor Preview (OpenFreeMap Warm-Light + Offline Fallback) */}
            {routeVisual ? (
              <div className="tts-citizen-route-map">
                {useMapLibrePreview && routeVisual.mapGeoJson ? (
                  <MapLibreVectorCanvas
                    bounds={routeVisual.mapGeoJson.bounds}
                    zonesGeoJson={routeVisual.mapGeoJson.zonesGeoJson}
                    roadsGeoJson={routeVisual.mapGeoJson.roadsGeoJson}
                    routesGeoJson={routeVisual.mapGeoJson.routesGeoJson}
                    hazardsGeoJson={routeVisual.mapGeoJson.hazardsGeoJson}
                    sheltersGeoJson={routeVisual.mapGeoJson.sheltersGeoJson}
                    contextGeoJson={routeVisual.mapGeoJson.contextGeoJson}
                    basemapTheme="warm-light"
                    compactHeight={215}
                    zoomScale={1}
                    onWebGLUnsupported={handlePreviewWebGLFallback}
                    ariaLabel={`Approved zone-level evacuation corridor from ${effectiveZoneId} to ${eligibility.assignedRoute?.destination_shelter_id ?? "shelter"}`}
                  />
                ) : (
                <svg
                  viewBox="0 0 560 210"
                  style={{ width: "100%", height: "195px", display: "block" }}
                  role="img"
                  aria-label={`Approved zone-level evacuation corridor from ${effectiveZoneId} to ${eligibility.assignedRoute?.destination_shelter_id ?? "shelter"}`}
                >
                  {/* Subtle parchment grid */}
                  {[40, 80, 120, 160].map((y) => (
                    <line
                      key={`gy-${y}`}
                      x1="0"
                      y1={y}
                      x2="560"
                      y2={y}
                      stroke="rgba(17,18,17,0.08)"
                      strokeWidth="1"
                    />
                  ))}
                  {[112, 224, 336, 448].map((x) => (
                    <line
                      key={`gx-${x}`}
                      x1={x}
                      y1="0"
                      x2={x}
                      y2="210"
                      stroke="rgba(17,18,17,0.08)"
                      strokeWidth="1"
                    />
                  ))}

                  {/* Background district road segments */}
                  {routeVisual.bgRoads.map((road) => (
                    <polyline
                      key={road.id}
                      points={road.points}
                      fill="none"
                      stroke="rgba(17,18,17,0.2)"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}

                  {/* Active Approved Corridor Halo + Primary Green Line */}
                  <polyline
                    points={routeVisual.polyline}
                    fill="none"
                    stroke="rgba(28,100,58,0.22)"
                    strokeWidth="12"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <polyline
                    points={routeVisual.polyline}
                    fill="none"
                    stroke="#1c643a"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Origin Zone Pin */}
                  <circle
                    cx={routeVisual.start[0]}
                    cy={routeVisual.start[1]}
                    r="10"
                    fill="#111211"
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                  <text
                    x={routeVisual.start[0]}
                    y={routeVisual.start[1] + 24}
                    textAnchor="middle"
                    fill="#111211"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {effectiveZoneId}
                  </text>

                  {/* Destination Shelter Pin */}
                  <circle
                    cx={routeVisual.end[0]}
                    cy={routeVisual.end[1]}
                    r="11"
                    fill="#1c643a"
                    stroke="#ffffff"
                    strokeWidth="2.5"
                  />
                  <text
                    x={routeVisual.end[0]}
                    y={Math.max(16, routeVisual.end[1] - 16)}
                    textAnchor="middle"
                    fill="#1c643a"
                    fontSize="11"
                    fontWeight="700"
                    fontFamily="IBM Plex Mono, monospace"
                  >
                    {eligibility.assignedRoute?.destination_shelter_id ?? "SHELTER"}
                  </text>
                </svg>
                )}

                <div
                  className="mono"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: "0.4rem",
                    fontSize: "0.72rem",
                    color: "#343631",
                    marginTop: "0.35rem",
                  }}
                >
                  <span>
                    <Navigation size={12} aria-hidden="true" />{" "}
                    {routeVisual.isMapped
                      ? "Schematic zone-to-shelter corridor from approved plan"
                      : "Schematic route preview (no GIS road tiles)"}
                  </span>
                  <span>
                    Segments:{" "}
                    {eligibility.assignedRoute?.segment_ids.join(" → ") ?? "N/A"}
                  </span>
                </div>
              </div>
            ) : null}

            {/* Verified Approval Header Strip */}
            <div
              style={{
                padding: "0.75rem 1.15rem",
                background: "#f9f8f4",
                borderBottom: "1px solid rgba(17,18,17,0.12)",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "0.5rem",
              }}
            >
              <div>
                <strong style={{ fontSize: "0.9rem" }}>
                  Approved Zone-Level Guidance:{" "}
                  <span className="mono">{eligibility.plan!.plan_id}</span>
                </strong>
                <div
                  className="mono"
                  style={{ fontSize: "0.72rem", color: "var(--tts-text-muted)" }}
                >
                  Rev {eligibility.planRevision} &middot; World State{" "}
                  {eligibility.worldStateVersion} &middot; Expires{" "}
                  {eligibility.expiresAt}
                </div>
              </div>
              <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                <LifecycleStatusBadge
                  status={eligibility.plan!.lifecycle_status}
                />
                <ZoneStatusBadge
                  status={eligibility.zoneTts!.evacuation_status}
                />
              </div>
            </div>

            {eligibility.hasSplitZoneAllocation ? (
              <div
                className="tts-callout tts-callout--critical"
                role="alert"
                style={{ margin: "0.85rem 1.15rem 0" }}
              >
                <strong>
                  SPLIT ZONE ALLOCATION — INDIVIDUAL GUIDANCE REQUIRED:
                </strong>{" "}
                Zone <span className="mono">{effectiveZoneId}</span> is split
                across {eligibility.assignedShelters.length} shelters. Do not
                assume one single route applies to all residents; follow your
                verified ward allocation below:
                <ul style={{ margin: "0.4rem 0 0", paddingLeft: "1.2rem" }}>
                  {eligibility.splitShelterRoutes.map(({ allocation, route }) => (
                    <li key={allocation.shelter_id} className="mono">
                      {allocation.shelter_id} ({allocation.assigned_population}{" "}
                      people) &rarr;{" "}
                      {route
                        ? `${route.route_id} (${route.estimated_transit_minutes}m, verified available)`
                        : "INDIVIDUAL ROUTE GUIDANCE WITHHELD (no verified available route to this shelter)"}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {/* Step-by-Step Evacuation Timeline (Derived from Approved Plan) */}
            <div
              className="tts-citizen-timeline"
              aria-label="Zone evacuation timeline"
            >
              <div className="tts-citizen-step">
                <span className="tts-citizen-step__dot">1</span>
                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  <Clock size={14} aria-hidden="true" /> Preparation Window
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "0.8rem", color: "#343631", marginTop: "0.15rem" }}
                >
                  Estimated zone preparation:{" "}
                  <strong>
                    {zoneSemantics
                      ? `${zoneSemantics.preparationMinutes.toFixed(1)} min`
                      : "N/A"}
                  </strong>
                </div>
                <div style={{ fontSize: "0.84rem", color: "var(--tts-text-muted)" }}>
                  Gather IDs, essential medicines, water, and mobile charger.
                  Assist elderly neighbors before departing.
                </div>
              </div>

              <div className="tts-citizen-step">
                <span className="tts-citizen-step__dot tts-citizen-step__dot--orange">
                  2
                </span>
                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  <Navigation size={14} aria-hidden="true" /> Depart via Approved
                  Zone Corridor
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "0.8rem", color: "#343631", marginTop: "0.15rem" }}
                >
                  {eligibility.assignedRoute
                    ? `${eligibility.assignedRoute.route_id} · Transit ${formatNullableMinutes(
                        eligibility.zoneTts?.transit_minutes ??
                          eligibility.assignedRoute.estimated_transit_minutes
                      )} · ${eligibility.assignedRoute.total_distance_km} km`
                    : "INDIVIDUAL WARD ASSIGNMENT REQUIRED"}
                </div>
                {eligibility.assignedRoute ? (
                  <div style={{ fontSize: "0.84rem", color: "var(--tts-text-muted)" }}>
                    Corridor segments:{" "}
                    <span className="mono">
                      {eligibility.assignedRoute.segment_ids.join(" → ")}
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="tts-citizen-step">
                <span className="tts-citizen-step__dot tts-citizen-step__dot--safe">
                  3
                </span>
                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  <MapPin size={14} aria-hidden="true" /> Arrive at Assigned
                  Shelter
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "0.8rem", color: "#1c643a", marginTop: "0.15rem" }}
                >
                  {eligibility.assignedShelters
                    .map(
                      (s) =>
                        `${s.shelter_id} (${s.assigned_population.toLocaleString()} zone residents)`
                    )
                    .join(" · ")}
                </div>
              </div>

              <div className="tts-citizen-step">
                <span className="tts-citizen-step__dot tts-citizen-step__dot--safe">
                  <CheckCircle2 size={12} aria-hidden="true" />
                </span>
                <div style={{ fontWeight: 700, fontSize: "0.95rem" }}>
                  Safety Buffer Before Projected Hazard Arrival
                </div>
                <div
                  className="mono"
                  style={{ fontSize: "0.82rem", color: "#1c643a", marginTop: "0.15rem" }}
                >
                  Time-to-Safety:{" "}
                  <strong>
                    {formatNullableMinutes(
                      eligibility.zoneTts?.time_to_safety_minutes ?? null
                    )}
                  </strong>{" "}
                  &middot; Margin:{" "}
                  <strong>
                    {formatNullableMinutes(
                      eligibility.zoneTts?.safety_margin_minutes ?? null,
                      { signed: true }
                    )}
                  </strong>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Version-bound Communication Artifact (Never auto-authorized from plan approval) */}
      <div className="tts-card">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
          }}
        >
          <span
            className={`tts-badge ${
              matchingApprovedArtifact
                ? "tts-badge--verified"
                : "tts-badge--warning"
            }`}
          >
            {matchingApprovedArtifact
              ? `APPROVED ARTIFACT (${matchingApprovedArtifact.artifact_id})`
              : "APPROVED COMMUNICATION ARTIFACT UNAVAILABLE"}
          </span>
          <button
            type="button"
            className="tts-btn-secondary"
            disabled={!matchingApprovedArtifact?.audio_url}
          >
            <Volume2 size={15} aria-hidden="true" />
            {matchingApprovedArtifact?.audio_url
              ? "Play Approved Audio"
              : "Voice Playback Disabled"}
          </button>
        </div>
        {matchingApprovedArtifact ? (
          <>
            <strong style={{ display: "block", marginTop: "0.55rem", fontSize: "1rem" }}>
              {matchingApprovedArtifact.headline}
            </strong>
            <p style={{ margin: "0.35rem 0 0", lineHeight: 1.55 }}>
              {matchingApprovedArtifact.body}
            </p>
            <div
              className="mono"
              style={{ fontSize: "0.74rem", marginTop: "0.35rem", color: "var(--tts-text-muted)" }}
            >
              Approval ID: {matchingApprovedArtifact.approval_id} &middot; World
              State: {matchingApprovedArtifact.world_state_version}
            </div>
            {matchingApprovedArtifact.audio_url ? (
              <audio
                controls
                preload="none"
                src={matchingApprovedArtifact.audio_url}
                aria-label={`Approved voice broadcast (${matchingApprovedArtifact.language})`}
                style={{ width: "100%", marginTop: "0.5rem" }}
              />
            ) : null}
          </>
        ) : mockDraftPreview ? (
          <div style={{ marginTop: "0.5rem" }}>
            <span className="tts-badge tts-badge--warning">
              DRAFT — NOT AUTHORIZED FOR HOUSEHOLD GUIDANCE
            </span>
            <p style={{ margin: "0.35rem 0 0", color: "var(--tts-text-muted)" }}>
              {mockDraftPreview.headline} (Drafts are never treated as approved
              guidance even after evacuation plan approval.)
            </p>
          </div>
        ) : (
          <p style={{ margin: "0.5rem 0 0", color: "var(--tts-text-muted)" }}>
            No independently approved communication artifact bound to this plan
            revision, world-state version, and language is available.
          </p>
        )}
      </div>

      {/* Offline Village Packs & PWA Readiness Card */}
      <div className="tts-card" style={{ fontSize: "0.86rem" }}>
        <div>
          <strong>Valid Offline Public Village Packs ({validPacks.length}):</strong>{" "}
          {validPacks.length > 0
            ? validPacks
                .map(
                  (p) =>
                    `${p.village_name} (${p.pack_version}, rev ${p.bound_plan_revision})`
                )
                .join(", ")
            : "None cached/valid (private household data excluded)."}
        </div>
        {offlineShellStatus ? (
          <div style={{ marginTop: "0.5rem" }}>
            {offlineReloadVerified ? (
              <span className="tts-badge tts-badge--verified">
                OFFLINE PWA READY ({offlineShellStatus.cacheName ?? "SW"}{" "}
                &middot; {offlineShellStatus.cachedAssets.length} shell assets +{" "}
                {validPacks.length} village packs)
              </span>
            ) : !offlineShellStatus.ready ? (
              <span className="tts-badge tts-badge--critical">
                OFFLINE RELOAD NOT READY: {offlineShellStatus.reason}
              </span>
            ) : (
              <span className="tts-badge tts-badge--warning">
                SHELL CACHED ({offlineShellStatus.cacheName ?? "SW"}) &mdash;{" "}
                {hasValidCachedPlan && validPacks.length > 0
                  ? "Plan verified"
                  : "Save a valid approved plan offline before disconnecting"}
              </span>
            )}
          </div>
        ) : null}
      </div>

      {/* Citizen Assistance Request Form */}
      <form className="tts-card tts-stack" onSubmit={handleAssistanceSubmit}>
        <div className="tts-form-group">
          <label className="tts-label" htmlFor="hh-assist-note">
            Report New Assistance Requirement (Submits to `/api/v1/field-reports`
            Online; Queued Offline)
          </label>
          <input
            id="hh-assist-note"
            className="tts-input"
            type="text"
            placeholder="e.g. Need wheelchair van pickup or medical oxygen"
            value={assistanceNote}
            onChange={(event) => setAssistanceNote(event.target.value)}
            style={{ minHeight: "48px", fontSize: "0.95rem" }}
          />
        </div>
        <button
          type="submit"
          className="tts-btn-primary"
          style={{ minHeight: "48px", width: "100%" }}
        >
          {isOnline
            ? "Submit Assistance Request"
            : "Queue Assistance Request Offline"}
        </button>
        {submittedConfirmation ? (
          <div className="tts-callout tts-callout--verified" role="status">
            <AlertTriangle size={14} aria-hidden="true" /> {submittedConfirmation}
          </div>
        ) : null}
      </form>
    </section>
  );
}
