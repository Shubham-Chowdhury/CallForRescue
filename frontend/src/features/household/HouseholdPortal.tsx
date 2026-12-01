import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Building2,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  HeartPulse,
  HelpCircle,
  Navigation,
  ShieldAlert,
  Trash2,
  UserCheck,
  Volume2,
  WifiOff,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  getScenarioTopology,
  resolveRoutePolyline,
} from "../../fixtures/scenarioTopologies";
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
  isWebGLSupported,
  MapLibreVectorCanvas,
  type GeoJsonFeatureCollection,
} from "../operations-map/MapLibreVectorCanvas";

export interface HouseholdPortalProps {
  activePlan: EvacuationPlanResponse | null;
  livePlanRevision?: string | null;
  liveWorldStateVersion?: string | null;
  livePlanExpiresAt?: string | null;
  cachedPlan: CachedApprovedPlan | null;
  villagePacks: OfflineVillagePack[];
  approvedCommunications?: ApprovedCommunicationArtifact[];
  queuedReports?: QueuedFieldReport[];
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

type CitizenScreen = "home" | "route" | "instructions" | "assistance" | "alerts";
type AssistanceCategory =
  | "Medical Assistance"
  | "Mobility / Elderly Support"
  | "Evacuation Assistance";

const ASSISTANCE_OPTIONS: Array<{
  id: AssistanceCategory;
  desc: string;
}> = [
  {
    id: "Medical Assistance",
    desc: "Urgent medical needs, oxygen, or medication support",
  },
  {
    id: "Mobility / Elderly Support",
    desc: "Wheelchair, stretcher, elderly, or disability assistance",
  },
  {
    id: "Evacuation Assistance",
    desc: "Transport or guided movement from your zone",
  },
];

const EMPTY_FC: GeoJsonFeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

function formatRequestLifecycleLabel(
  rep: QueuedFieldReport,
  isOnline: boolean
): string {
  if (rep.verification_state === "VERIFIED") return "Verified by an official";
  if (rep.sync_status === "SYNCED") return "Submitted";
  if (isOnline && rep.sync_status === "QUEUED") return "Pending synchronization";
  return "Saved offline";
}

export function HouseholdPortal({
  activePlan,
  livePlanRevision = null,
  liveWorldStateVersion = null,
  livePlanExpiresAt = null,
  cachedPlan,
  villagePacks,
  approvedCommunications = [],
  queuedReports = [],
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
  const availableZones = useMemo(
    () =>
      activePlan
        ? activePlan.zone_tts_results.map((z) => z.zone_id)
        : dataset
          ? dataset.zones.map((z) => z.zone_id)
          : cachedPlan
            ? cachedPlan.payload.zone_tts_results.map((z) => z.zone_id)
            : [],
    [activePlan, dataset, cachedPlan]
  );

  const [screen, setScreen] = useState<CitizenScreen>("home");
  const [selectedZoneId, setSelectedZoneId] = useState<string>(
    availableZones[0] ?? ""
  );
  const [language, setLanguage] = useState<"en" | "as" | "brx">("en");
  const [assistCategory, setAssistCategory] =
    useState<AssistanceCategory>("Medical Assistance");
  const [assistanceNote, setAssistanceNote] = useState<string>("");
  const [submittedNotice, setSubmittedNotice] = useState<string | null>(null);
  const [now, setNow] = useState<Date>(() => new Date());
  const [webglDisabled, setWebglDisabled] = useState(
    () => !isWebGLSupported()
  );

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(timer);
  }, []);

  const effectiveZoneId =
    selectedZoneId && availableZones.includes(selectedZoneId)
      ? selectedZoneId
      : availableZones[0] ?? "";

  useEffect(() => {
    if (effectiveZoneId && effectiveZoneId !== selectedZoneId) {
      setSelectedZoneId(effectiveZoneId);
    }
  }, [effectiveZoneId, selectedZoneId]);

  const effectivePlan = isOnline
    ? activePlan ?? cachedPlan?.payload ?? null
    : cachedPlan?.payload ?? activePlan ?? null;

  const isCachedValid =
    cachedPlan !== null &&
    verifyPlanIntegrity(cachedPlan) &&
    !isRecordExpired(cachedPlan.expires_at, now) &&
    !invalidatedPlanIds.includes(cachedPlan.plan_id);

  const eligibility = useMemo(
    () =>
      evaluateHouseholdGuidanceEligibility({
        livePlan: isOnline ? activePlan : null,
        livePlanRevision,
        liveWorldStateVersion,
        livePlanExpiresAt,
        cachedPlan,
        zoneId: effectiveZoneId,
        invalidatedPlanIds,
        latestWorldStateVersion,
        now,
      }),
    [
      isOnline,
      activePlan,
      livePlanRevision,
      liveWorldStateVersion,
      livePlanExpiresAt,
      cachedPlan,
      effectiveZoneId,
      invalidatedPlanIds,
      latestWorldStateVersion,
      now,
    ]
  );

  const isEligible = eligibility.status === "ELIGIBLE";
  const primaryShelter = eligibility.assignedShelters[0] ?? null;

  const validPacks = useMemo(
    () =>
      villagePacks.filter(
        (pack) =>
          verifyPackIntegrity(pack) &&
          !isRecordExpired(pack.expires_at, now) &&
          !invalidatedPlanIds.includes(pack.bound_plan_id)
      ),
    [villagePacks, invalidatedPlanIds, now]
  );

  const topology = useMemo(
    () => (effectivePlan ? getScenarioTopology(effectivePlan.scenario_id) : null),
    [effectivePlan]
  );

  const zoneDisplayName = useMemo(() => {
    const topoZone = topology?.zones.find((z) => z.zone_id === effectiveZoneId);
    if (topoZone) return topoZone.name;
    const mockZone = isMockMode
      ? dataset?.zones.find((z) => z.zone_id === effectiveZoneId)
      : undefined;
    return mockZone?.name ?? effectiveZoneId;
  }, [topology, isMockMode, dataset, effectiveZoneId]);

  const assignedShelterName = useMemo(() => {
    const shelterId = primaryShelter?.shelter_id;
    if (!shelterId) return null;
    const topoShelter = topology?.shelters.find(
      (s) => s.shelter_id === shelterId
    );
    if (topoShelter) return topoShelter.name;
    const mockShelter = isMockMode
      ? dataset?.shelters.find((s) => s.shelter_id === shelterId)
      : undefined;
    return mockShelter?.name ?? shelterId;
  }, [primaryShelter, topology, isMockMode, dataset]);

  const approvedCommForLang = useMemo(() => {
    if (!isEligible || !effectivePlan) return null;
    return (
      approvedCommunications.find(
        (art) =>
          art.language === language &&
          art.plan_id === effectivePlan.plan_id &&
          !isRecordExpired(art.expires_at, now) &&
          Boolean(art.approval_id)
      ) ?? null
    );
  }, [isEligible, effectivePlan, approvedCommunications, language, now]);

  // Verified route geometry for focused Route screen
  const routeMapData = useMemo(() => {
    if (
      !isEligible ||
      eligibility.individualAssignmentRequired ||
      !eligibility.assignedRoute ||
      !primaryShelter ||
      !topology
    ) {
      return null;
    }
    const polyline = resolveRoutePolyline(
      topology,
      eligibility.assignedRoute.segment_ids,
      effectiveZoneId,
      primaryShelter.shelter_id
    );
    const zoneNode = topology.zones.find((z) => z.zone_id === effectiveZoneId);
    const shelterNode = topology.shelters.find(
      (s) => s.shelter_id === primaryShelter.shelter_id
    );
    const routeFc: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features:
        polyline.length >= 2
          ? [
              {
                type: "Feature",
                geometry: { type: "LineString", coordinates: polyline },
                properties: {
                  route_id: eligibility.assignedRoute.route_id,
                  corridor_role: "primary",
                },
              },
            ]
          : [],
    };
    const sheltersFc: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: shelterNode
        ? [
            {
              type: "Feature",
              geometry: { type: "Point", coordinates: shelterNode.coordinates },
              properties: {
                shelter_id: shelterNode.shelter_id,
                name: shelterNode.name,
                assigned: true,
              },
            },
          ]
        : [],
    };
    const zonesFc: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: zoneNode
        ? [
            {
              type: "Feature",
              geometry: {
                type: "Polygon",
                coordinates: topology.zone_territories?.[zoneNode.zone_id] ?? [
                  [
                    [zoneNode.centroid[0] - 0.01, zoneNode.centroid[1] - 0.01],
                    [zoneNode.centroid[0] + 0.01, zoneNode.centroid[1] - 0.01],
                    [zoneNode.centroid[0] + 0.01, zoneNode.centroid[1] + 0.01],
                    [zoneNode.centroid[0] - 0.01, zoneNode.centroid[1] + 0.01],
                    [zoneNode.centroid[0] - 0.01, zoneNode.centroid[1] - 0.01],
                  ],
                ],
              },
              properties: {
                zone_id: zoneNode.zone_id,
                name: zoneNode.name,
                is_selected: true,
              },
            },
          ]
        : [],
    };
    return {
      bounds: topology.bounds,
      routeFc,
      sheltersFc,
      zonesFc,
    };
  }, [eligibility, topology, effectiveZoneId]);

  const myAssistanceRequests = useMemo(
    () =>
      queuedReports.filter((r) => r.category === "HOUSEHOLD_ASSISTANCE"),
    [queuedReports]
  );

  const canSaveOffline =
    isOnline &&
    activePlan !== null &&
    activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
    !activePlan.invalidated_at &&
    !invalidatedPlanIds.includes(activePlan.plan_id);

  const handleAssistanceSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const note = assistanceNote.trim();
    const summary = note
      ? `[${assistCategory}] ${note}`
      : `[${assistCategory}] Assistance requested for ${effectiveZoneId || "zone"}`;
    onSubmitAssistanceRequest({
      client_submission_id: `CIT-${Date.now().toString(36).toUpperCase()}`,
      scenario_id: effectivePlan?.scenario_id ?? "unknown-scenario",
      category: "HOUSEHOLD_ASSISTANCE",
      target_id: effectiveZoneId || "ZONE-UNKNOWN",
      summary,
      severity: "WARNING",
      submitted_by: "citizen-portal",
    });
    setAssistanceNote("");
    setSubmittedNotice(
      isOnline
        ? "Request recorded and queued for submission to district command."
        : "Saved offline on this device. Will sync automatically when online."
    );
  };

  const isAwaitingApproval =
    isOnline &&
    activePlan !== null &&
    activePlan.lifecycle_status === "PENDING_OFFICIAL_APPROVAL" &&
    !activePlan.invalidated_at &&
    !invalidatedPlanIds.includes(activePlan.plan_id);

  // Determine the 1 of 7 clean user-facing guidance states
  const guidanceHeadline = (() => {
    if (isEligible && !eligibility.individualAssignmentRequired) {
      return "Evacuation Plan is Ready";
    }
    if (eligibility.individualAssignmentRequired) {
      return "Check Local Ward Assignment";
    }
    if (isAwaitingApproval) {
      return "Awaiting Official Approval";
    }
    if (eligibility.status === "EXPIRED") {
      return "Plan Expired";
    }
    if (eligibility.status === "INVALIDATED") {
      return "Guidance Withdrawn";
    }
    if (eligibility.status === "UNAVAILABLE") {
      return "No Feasible Evacuation Route";
    }
    if (!isOnline && !isCachedValid) {
      return "Offline — No Saved Guidance";
    }
    return "Awaiting Official Approval";
  })();

  return (
    <section
      className="tts-cit-shell"
      aria-label="Citizen emergency guidance application"
    >
      {/* 1. Minimal Top Bar: Brand + Language Selector + Alerts Pill (NO 4-tab nav) */}
      <header className="tts-cit-topbar">
        <div className="tts-cit-brand">
          <h2 className="tts-cit-brand__title">
            callforrescue<span>.</span>
            <span className="sr-only"> — Household Evacuation Portal</span>
          </h2>
        </div>

        <div className="tts-cit-topbar__right">
          <label className="sr-only" htmlFor="citizen-lang-select">
            Select language
          </label>
          <select
            id="citizen-lang-select"
            className="tts-cit-lang-select"
            value={language}
            onChange={(e) =>
              setLanguage(e.target.value as "en" | "as" | "brx")
            }
          >
            <option value="en">EN · English</option>
            <option value="as">AS · অসমীয়া</option>
            <option value="brx">BRX · बड़ो</option>
          </select>

          <button
            type="button"
            className="tts-cit-alerts-pill"
            onClick={() => setScreen(screen === "alerts" ? "home" : "alerts")}
          >
            <Bell size={15} aria-hidden="true" />
            <span>Alerts</span>
          </button>
        </div>
      </header>

      {/* Offline Banner (when offline) */}
      {!isOnline ? (
        <div className="tts-cit-offline-bar" role="status">
          <WifiOff size={16} aria-hidden="true" />
          <div>
            <strong>OFFLINE (CACHED MODE)</strong>
            <div style={{ fontSize: "0.76rem" }}>
              Offline guidance cannot reflect environmental changes or server
              plan invalidations.
            </div>
          </div>
        </div>
      ) : null}

      {/* FOCUSED SCREEN 1: HOMEPAGE */}
      {screen === "home" ? (
        <div className="tts-cit-screen">
          {/* Population Zone Selection */}
          <div className="tts-cit-zone-box">
            <label className="tts-cit-label" htmlFor="citizen-zone-select">
              Select Zone Assignment
            </label>
            <select
              id="citizen-zone-select"
              className="tts-cit-select"
              value={effectiveZoneId}
              onChange={(e) => setSelectedZoneId(e.target.value)}
              disabled={availableZones.length === 0}
            >
              {availableZones.length === 0 ? (
                <option value="">No zones loaded</option>
              ) : (
                availableZones.map((zId) => {
                  const zName =
                    topology?.zones.find((z) => z.zone_id === zId)?.name ??
                    (isMockMode
                      ? dataset?.zones.find((z) => z.zone_id === zId)?.name
                      : undefined);
                  return (
                    <option key={zId} value={zId}>
                      {zName ? `${zId} — ${zName}` : zId}
                    </option>
                  );
                })
              )}
            </select>
          </div>

          {/* State-Driven Emergency Guidance Card */}
          <div
            className={`tts-cit-hero-card ${
              isEligible && !eligibility.individualAssignmentRequired
                ? "tts-cit-hero-card--approved"
                : isAwaitingApproval
                  ? "tts-cit-hero-card--pending"
                  : eligibility.status === "UNAVAILABLE" ||
                      eligibility.status === "INVALIDATED" ||
                      eligibility.status === "EXPIRED"
                    ? "tts-cit-hero-card--warn"
                    : "tts-cit-hero-card--pending"
            }`}
          >
            <div className="tts-cit-status-pill">
              {isEligible && !eligibility.individualAssignmentRequired ? (
                <>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>OFFICIALLY APPROVED</span>
                </>
              ) : isAwaitingApproval ? (
                <>
                  <Clock size={16} aria-hidden="true" />
                  <span>
                    DRAFT — NOT AUTHORIZED FOR HOUSEHOLD GUIDANCE (Guidance Status:{" "}
                    {eligibility.status})
                  </span>
                </>
              ) : eligibility.status === "UNAVAILABLE" ||
                eligibility.status === "INVALIDATED" ||
                eligibility.status === "EXPIRED" ? (
                <>
                  <AlertTriangle size={16} aria-hidden="true" />
                  <span>Guidance Status: {eligibility.status}</span>
                </>
              ) : (
                <>
                  <Clock size={16} aria-hidden="true" />
                  <span>Guidance Status: {eligibility.status}</span>
                </>
              )}
            </div>

            <h3 className="tts-cit-hero-title">{guidanceHeadline}</h3>

            {isEligible && !eligibility.individualAssignmentRequired ? (
              <>
                <p className="tts-cit-hero-body">
                  <strong>Approved Zone-Level Guidance:</strong> Follow your
                  zone corridor to the assigned shelter below.{" "}
                  <span className="tts-cit-muted-inline">
                    (NOT HOUSEHOLD GPS NAVIGATION)
                  </span>
                </p>

                {/* Assigned Shelter Card */}
                {primaryShelter ? (
                  <div className="tts-cit-shelter-card">
                    <Building2 size={20} aria-hidden="true" />
                    <div>
                      <div className="tts-cit-shelter-card__lbl">
                        YOUR ASSIGNED SHELTER
                      </div>
                      <div className="tts-cit-shelter-card__name">
                        {assignedShelterName}
                      </div>
                      <div className="mono tts-cit-shelter-card__id">
                        {primaryShelter.shelter_id}
                      </div>
                    </div>
                  </div>
                ) : null}

                {/* Primary View Route CTA + Instructions */}
                <button
                  type="button"
                  className="tts-cit-btn tts-cit-btn--primary"
                  onClick={() => setScreen("route")}
                >
                  <Navigation size={18} aria-hidden="true" />
                  View Route
                </button>

                <button
                  type="button"
                  className="tts-cit-btn tts-cit-btn--secondary"
                  onClick={() => setScreen("instructions")}
                >
                  <span>Evacuation Instructions</span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </>
            ) : eligibility.individualAssignmentRequired ? (
              <>
                <p className="tts-cit-hero-body">
                  <strong>INDIVIDUAL WARD ASSIGNMENT REQUIRED:</strong>{" "}
                  {zoneDisplayName} is split across multiple shelters.{" "}
                  <strong>INDIVIDUAL ROUTE GUIDANCE WITHHELD</strong> until
                  your ward officer confirms your shelter assignment.
                </p>
                {eligibility.splitShelterRoutes.length > 0 ? (
                  <div className="tts-cit-split-list">
                    {eligibility.splitShelterRoutes.map((s) => (
                      <div
                        key={s.allocation.shelter_id}
                        className="tts-cit-split-item mono"
                      >
                        {s.allocation.shelter_id} (
                        {s.allocation.assigned_population.toLocaleString()}{" "}
                        assigned)
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p className="tts-cit-hero-body">
                {isAwaitingApproval
                  ? "Evacuation plan is being reviewed by authorities. Wait for official approval before moving."
                  : eligibility.status === "UNAVAILABLE"
                    ? "Currently, a safe evacuation route is not available for your zone. Stay at a safe location, follow official alerts, and wait for the next update."
                    : eligibility.status === "INVALIDATED"
                      ? "Previous guidance was withdrawn due to changed conditions. Do not follow outdated routes; wait for a newly approved plan."
                      : eligibility.status === "EXPIRED"
                        ? "This evacuation plan has expired. Wait for authorities to publish an updated plan."
                        : !isOnline
                          ? "No valid approved guidance is saved on this device. Reconnect when possible to download official instructions."
                          : "Evacuation plan is being reviewed by authorities. Wait for official approval before moving."}
              </p>
            )}
          </div>

          {/* Primary Assistance Action */}
          <button
            type="button"
            className="tts-cit-btn tts-cit-btn--assist"
            onClick={() => setScreen("assistance")}
          >
            <HelpCircle size={18} aria-hidden="true" />
            Request Assistance
          </button>

          {/* Compact Official Bulletin Strip */}
          <div className="tts-cit-bulletin-strip">
            {approvedCommForLang ? (
              <>
                <div className="tts-cit-bulletin-strip__head">
                  <span className="mono">
                    APPROVED ARTIFACT ({approvedCommForLang.artifact_id})
                  </span>
                </div>
                <strong>{approvedCommForLang.headline}</strong>
                <p>{approvedCommForLang.body}</p>
                {approvedCommForLang.audio_url ? (
                  <audio
                    controls
                    src={approvedCommForLang.audio_url}
                    style={{ width: "100%", height: "34px" }}
                  />
                ) : (
                  <span className="tts-cit-audio-note">
                    <Volume2 size={13} aria-hidden="true" /> Voice Playback
                    Disabled (no approved audio attached)
                  </span>
                )}
              </>
            ) : (
              <div className="tts-cit-audio-note">
                <ShieldAlert size={14} aria-hidden="true" />
                <span>APPROVED COMMUNICATION ARTIFACT UNAVAILABLE</span>
              </div>
            )}
          </div>

          {/* Compact Offline Save & Readiness Controls */}
          <div className="tts-cit-offline-controls">
            <button
              type="button"
              className="tts-cit-btn tts-cit-btn--subtle"
              disabled={!canSaveOffline}
              onClick={onCacheApprovedPlan}
            >
              <Download size={15} aria-hidden="true" />
              Save Approved Plan Offline
            </button>
            {cachedPlan ? (
              <button
                type="button"
                className="tts-cit-btn tts-cit-btn--subtle"
                onClick={onClearOfflineData}
              >
                <Trash2 size={14} aria-hidden="true" />
                Clear Saved Data
              </button>
            ) : null}
          </div>

          <div className="tts-cit-foot-meta mono">
            {validPacks.length > 0 ? (
              <span>Valid Offline Public Village Packs ({validPacks.length})</span>
            ) : null}
            {offlineShellStatus?.ready ? (
              <span>
                OFFLINE PWA READY ({offlineShellStatus.cacheName ?? "tts-v3-shell-v3"})
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* FOCUSED SCREEN 2: EVACUATION ROUTE */}
      {screen === "route" ? (
        <div className="tts-cit-screen">
          <button
            type="button"
            className="tts-cit-back-btn"
            onClick={() => setScreen("home")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Evacuation Route</span>
          </button>

          {!isEligible ||
          eligibility.individualAssignmentRequired ||
          !eligibility.assignedRoute ? (
            <div className="tts-cit-hero-card tts-cit-hero-card--warn">
              <h3 className="tts-cit-hero-title">Route Unavailable</h3>
              <p className="tts-cit-hero-body">
                No individually actionable route can be displayed for this zone
                under the current plan state.
              </p>
            </div>
          ) : (
            <>
              <div className="tts-cit-route-notice">
                Zone-to-shelter corridor only —{" "}
                <strong>NOT HOUSEHOLD GPS NAVIGATION</strong>. Follow field
                officers on the ground.
              </div>

              {routeMapData && !webglDisabled ? (
                <div className="tts-cit-map-box">
                  <MapLibreVectorCanvas
                    bounds={routeMapData.bounds}
                    zonesGeoJson={routeMapData.zonesFc}
                    roadsGeoJson={EMPTY_FC}
                    routesGeoJson={routeMapData.routeFc}
                    hazardsGeoJson={EMPTY_FC}
                    sheltersGeoJson={routeMapData.sheltersFc}
                    zoomScale={1}
                    basemapTheme="warm-light"
                    compactHeight={260}
                    onWebGLUnsupported={() => setWebglDisabled(true)}
                    ariaLabel="Zone to shelter evacuation corridor map"
                  />
                </div>
              ) : null}

              <div className="tts-cit-card">
                <div className="tts-cit-shelter-card__lbl">
                  VERIFIED CORRIDOR SUMMARY
                </div>
                <div className="tts-cit-route-steps">
                  <div>
                    <strong>1. Origin Zone:</strong> {zoneDisplayName} (
                    <span className="mono">{effectiveZoneId}</span>)
                  </div>
                  <div>
                    <strong>2. Verified Corridor:</strong>{" "}
                    <span className="mono">
                      {eligibility.assignedRoute.segment_ids.join(" → ")}
                    </span>
                  </div>
                  <div>
                    <strong>3. Destination Shelter:</strong>{" "}
                    {assignedShelterName} (
                    <span className="mono">
                      {primaryShelter?.shelter_id}
                    </span>
                    )
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="tts-cit-btn tts-cit-btn--primary"
                onClick={() => setScreen("instructions")}
              >
                <span>Read Evacuation Instructions</span>
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      ) : null}

      {/* FOCUSED SCREEN 3: EVACUATION INSTRUCTIONS */}
      {screen === "instructions" ? (
        <div className="tts-cit-screen">
          <button
            type="button"
            className="tts-cit-back-btn"
            onClick={() => setScreen("home")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Evacuation Instructions</span>
          </button>

          <div className="tts-cit-card">
            <strong>1. Before You Leave</strong>
            <p>
              Gather essential documents, drinking water, and daily medicines.
              Confirm your assigned shelter ({assignedShelterName ?? "pending"}).
            </p>
          </div>
          <div className="tts-cit-card">
            <strong>2. While Moving</strong>
            <p>
              Use only the officially approved zone corridor and avoid closed or
              flooded roads. Follow local emergency officers.
            </p>
          </div>
          <div className="tts-cit-card">
            <strong>3. At the Shelter</strong>
            <p>
              Check in at the shelter desk upon arrival and wait for further
              official updates.
            </p>
          </div>
          <div className="tts-cit-route-notice">
            Follow only officially approved instructions. Avoid unverified
            updates.
          </div>
        </div>
      ) : null}

      {/* FOCUSED SCREEN 4: REQUEST ASSISTANCE */}
      {screen === "assistance" ? (
        <div className="tts-cit-screen">
          <button
            type="button"
            className="tts-cit-back-btn"
            onClick={() => setScreen("home")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Request Assistance</span>
          </button>

          <form className="tts-cit-form" onSubmit={handleAssistanceSubmit}>
            <div className="tts-cit-label">Select type of help</div>
            <div className="tts-cit-radio-list">
              {ASSISTANCE_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className={`tts-cit-radio-card ${
                    assistCategory === opt.id ? "tts-cit-radio-card--active" : ""
                  }`}
                >
                  <input
                    type="radio"
                    name="citizen-assist-category"
                    checked={assistCategory === opt.id}
                    onChange={() => setAssistCategory(opt.id)}
                  />
                  <div>
                    <strong>{opt.id}</strong>
                    <span>{opt.desc}</span>
                  </div>
                </label>
              ))}
            </div>

            <div className="tts-cit-zone-box">
              <label className="tts-cit-label" htmlFor="citizen-assist-note">
                Report New Assistance Requirement
              </label>
              <textarea
                id="citizen-assist-note"
                className="tts-cit-textarea"
                rows={3}
                placeholder="Optional details (landmark, number of people, specific need)..."
                value={assistanceNote}
                onChange={(e) => setAssistanceNote(e.target.value)}
              />
            </div>

            <button
              type="submit"
              className="tts-cit-btn tts-cit-btn--orange"
            >
              <HeartPulse size={18} aria-hidden="true" />
              Queue Assistance Request
            </button>

            <p className="tts-cit-helper">
              Your request will be saved on this device and sent when network is
              available. Submitting a request does not confirm that a rescue
              team has been dispatched.
            </p>
          </form>

          {submittedNotice ? (
            <div className="tts-cit-confirm-box" role="status">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>{submittedNotice}</span>
            </div>
          ) : null}

          {myAssistanceRequests.length > 0 ? (
            <div className="tts-cit-card">
              <div className="tts-cit-shelter-card__lbl">
                YOUR ASSISTANCE REQUESTS ({myAssistanceRequests.length})
              </div>
              <div className="tts-cit-req-list">
                {myAssistanceRequests.map((rep) => (
                  <div key={rep.client_submission_id} className="tts-cit-req-row">
                    <div>
                      <strong>{rep.summary}</strong>
                      <div className="mono" style={{ fontSize: "0.72rem", color: "#575B55" }}>
                        {rep.target_id} · {rep.client_submission_id}
                      </div>
                    </div>
                    <span className="tts-cit-req-badge">
                      <UserCheck size={12} aria-hidden="true" />
                      {formatRequestLifecycleLabel(rep, isOnline)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* FOCUSED SCREEN 5: OFFICIAL ALERTS */}
      {screen === "alerts" ? (
        <div className="tts-cit-screen">
          <button
            type="button"
            className="tts-cit-back-btn"
            onClick={() => setScreen("home")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Official Alerts</span>
          </button>

          {approvedCommForLang ? (
            <div className="tts-cit-card">
              <div className="tts-cit-status-pill">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>OFFICIALLY APPROVED</span>
              </div>
              <h3 style={{ margin: "0.35rem 0 0.25rem", fontSize: "1.05rem" }}>
                {approvedCommForLang.headline}
              </h3>
              <p style={{ margin: 0, lineHeight: 1.5 }}>
                {approvedCommForLang.body}
              </p>
            </div>
          ) : (
            <div className="tts-cit-card">
              <strong>No approved alerts available</strong>
              <p style={{ margin: "0.25rem 0 0", color: "#575B55" }}>
                Only officially approved, non-expired bulletins are shown here.
              </p>
            </div>
          )}

          <div className="tts-cit-route-notice">
            Voice call alerts: Telephony not configured (deferred).
          </div>
        </div>
      ) : null}
    </section>
  );
}
