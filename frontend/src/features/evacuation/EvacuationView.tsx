import {
  Activity,
  AlertTriangle,
  Calculator,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  GitBranch,
  MapPin,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import {
  LifecycleStatusBadge,
  ZoneStatusBadge,
} from "../../components/StatusBadge";
import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
import type {
  DerivedHouseholdPlanRow,
  DistrictMapDataset,
} from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  RouteAssessment,
  ShelterAllocation,
  ZoneTimeToSafetyResult,
} from "../../types/contracts";
import {
  evaluateZoneTimingSemantics,
  formatNullableMinutes,
  type ZoneTimingSemantics,
} from "../../utils/timingSemantics";
import {
  isWebGLSupported,
  MapLibreVectorCanvas,
} from "../operations-map/MapLibreVectorCanvas";
import { buildZoneRoutePreviewData } from "./zoneRoutePreviewBuilder";

export interface EvacuationViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  previousPlan?: EvacuationPlanResponse | null;
  isPlanExpired: boolean;
  isMockMode: boolean;
  scheduledClosures?: Record<string, number>;
  isRunningScenario?: boolean;
  onRecalculatePlan?: () => void;
  initialView?: EvacuationTab;
}

type EvacuationTab = "overview" | "allocation" | "schedule" | "evidence";

interface ZoneSummaryModel {
  tts: ZoneTimeToSafetyResult;
  timing: ZoneTimingSemantics;
  zoneName: string;
  population: number | null;
  vulnerablePopulation: number | null;
  assignedPopulation: number;
  unresolvedPopulation: number;
  allocations: ShelterAllocation[];
  activeAllocations: ShelterAllocation[];
  isSplitZone: boolean;
  routes: RouteAssessment[];
  primaryRoute: RouteAssessment | null;
  alternativeRoutes: RouteAssessment[];
  hazardLevel: string;
}

const ENGINE_DESCRIPTIONS: Record<
  string,
  { title: string; summary: string }
> = {
  "ENG-01": {
    title: "ENG-01 — Hazard Estimation",
    summary:
      "Computes projected hazard arrival horizons (time_to_impact_minutes) and severity indices per population zone.",
  },
  "ENG-02": {
    title: "ENG-02 — Time-Dependent Routing",
    summary:
      "Evaluates candidate evacuation corridors against active road closures, scheduled closure deadlines, and congestion.",
  },
  "ENG-03": {
    title: "ENG-03 — Time-to-Safety",
    summary:
      "Calculates Mobilization + Clearance + Transit + Safety Buffer and compares against Hazard Arrival for safety margin.",
  },
  "ENG-04": {
    title: "ENG-04 — Shelter Allocation",
    summary:
      "Assigns zone populations to reachable shelters within certified capacity bounds and records any unresolved overflow.",
  },
};

export function EvacuationView({
  dataset,
  activePlan,
  previousPlan = null,
  isPlanExpired,
  isMockMode,
  scheduledClosures = {},
  isRunningScenario = false,
  onRecalculatePlan,
  initialView = "overview",
}: EvacuationViewProps) {
  const [activeView, setActiveView] = useState<EvacuationTab>(initialView);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);
  const [routePreviewOpen, setRoutePreviewOpen] = useState(true);
  const [webglDisabled, setWebglDisabled] = useState(
    () => !isWebGLSupported()
  );
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const topology = useMemo(
    () => (activePlan ? getScenarioTopology(activePlan.scenario_id) : null),
    [activePlan]
  );

  // Build dynamic per-zone models strictly from backend plan + matched topology/dataset
  const zoneModels: ZoneSummaryModel[] = useMemo(() => {
    if (!activePlan) return [];

    return activePlan.zone_tts_results.map((tts) => {
      const timing = evaluateZoneTimingSemantics(
        tts,
        activePlan.route_assessments,
        activePlan.shelter_allocations,
        activePlan.division_assessments
      );
      const routes = activePlan.route_assessments.filter(
        (r) => r.zone_id === tts.zone_id
      );
      const primaryRoute =
        tts.recommended_route_id !== null
          ? routes.find((r) => r.route_id === tts.recommended_route_id) ?? null
          : null;
      const alternativeRoutes = routes.filter(
        (r) => r.route_id !== tts.recommended_route_id
      );
      const allocations = activePlan.shelter_allocations.filter(
        (a) => a.zone_id === tts.zone_id
      );
      const activeAllocations = allocations.filter(
        (a) => a.assigned_population > 0
      );
      const assignedPopulation = activeAllocations.reduce(
        (sum, a) => sum + a.assigned_population,
        0
      );
      // Unassigned overflow is zone-level on allocation rows; take max across zone rows to avoid double-counting
      const unresolvedPopulation = allocations.reduce(
        (maxVal, a) => Math.max(maxVal, a.unassigned_overflow),
        0
      );

      const topoZone = topology?.zones.find((z) => z.zone_id === tts.zone_id);
      const mockZone = isMockMode
        ? dataset?.zones.find((z) => z.zone_id === tts.zone_id)
        : undefined;
      const derivedPopFromAllocs =
        allocations.length > 0
          ? assignedPopulation + unresolvedPopulation
          : null;
      const population =
        topoZone?.population ?? derivedPopFromAllocs;
      const vulnerablePopulation = isMockMode && dataset
        ? dataset.households
            .filter(
              (h) =>
                h.zone_id === tts.zone_id &&
                h.assistance_requirements.length > 0
            )
            .reduce((sum, h) => sum + h.member_count, 0)
        : null;
      const hazardImpact = activePlan.hazard_impacts.find(
        (h) => h.zone_id === tts.zone_id
      );

      return {
        tts,
        timing,
        zoneName: topoZone?.name ?? mockZone?.name ?? tts.zone_id,
        population,
        vulnerablePopulation,
        assignedPopulation,
        unresolvedPopulation,
        allocations,
        activeAllocations,
        isSplitZone: activeAllocations.length > 1,
        routes,
        primaryRoute,
        alternativeRoutes,
        hazardLevel: hazardImpact?.impact_level ?? "UNKNOWN",
      };
    });
  }, [activePlan, topology, dataset, isMockMode]);

  // Keep selectedZoneId valid across scenario/plan changes
  const effectiveZoneId = useMemo(() => {
    if (
      selectedZoneId &&
      zoneModels.some((z) => z.tts.zone_id === selectedZoneId)
    ) {
      return selectedZoneId;
    }
    return zoneModels[0]?.tts.zone_id ?? null;
  }, [selectedZoneId, zoneModels]);

  useEffect(() => {
    if (effectiveZoneId && effectiveZoneId !== selectedZoneId) {
      setSelectedZoneId(effectiveZoneId);
    }
  }, [effectiveZoneId, selectedZoneId]);

  const selectedZone = useMemo(
    () => zoneModels.find((z) => z.tts.zone_id === effectiveZoneId) ?? null,
    [zoneModels, effectiveZoneId]
  );

  // Aggregate metrics strictly from backend results
  const summaryMetrics = useMemo(() => {
    const totalZones = zoneModels.length;
    const feasibleModels = zoneModels.filter(
      (z) => !z.timing.isInfeasible && z.timing.isTimingAvailable
    );
    const totalPopKnown = zoneModels.every((z) => z.population !== null);
    const totalPopAtRisk = totalPopKnown
      ? zoneModels.reduce((sum, z) => sum + (z.population ?? 0), 0)
      : null;
    const totalAssigned = zoneModels.reduce(
      (sum, z) => sum + z.assignedPopulation,
      0
    );
    const totalUnresolved = zoneModels.reduce(
      (sum, z) => sum + z.unresolvedPopulation,
      0
    );
    const assignedShelterIds = new Set(
      zoneModels.flatMap((z) =>
        z.activeAllocations.map((a) => a.shelter_id)
      )
    );
    const feasibleTtsValues = feasibleModels
      .map((z) => z.tts.time_to_safety_minutes)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    const maxTts =
      feasibleTtsValues.length > 0 ? Math.max(...feasibleTtsValues) : null;

    // Unified timeline scale across all zones so horizontal Gantt bars are directly comparable
    const timelineMaxMinutes = Math.max(
      120,
      ...zoneModels.map((z) =>
        Math.max(
          z.tts.time_to_impact_minutes,
          z.tts.time_to_safety_minutes ?? z.timing.preparationMinutes
        )
      )
    );

    return {
      totalZones,
      feasibleCount: feasibleModels.length,
      totalPopAtRisk,
      totalAssigned,
      totalUnresolved,
      assignedSheltersCount: assignedShelterIds.size,
      maxTts,
      timelineMaxMinutes,
    };
  }, [zoneModels]);

  const routePreviewData = useMemo(() => {
    if (!activePlan || !effectiveZoneId) return null;
    return buildZoneRoutePreviewData(
      activePlan,
      effectiveZoneId,
      dataset,
      isMockMode,
      scheduledClosures
    );
  }, [activePlan, effectiveZoneId, dataset, isMockMode, scheduledClosures]);

  // Household registry (strictly mock mode only)
  const householdRows: DerivedHouseholdPlanRow[] = useMemo(() => {
    if (!isMockMode || !dataset) return [];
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
          tts &&
          tts.recommended_route_id &&
          tts.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED"
            ? tts.safety_margin_minutes
            : null,
        evacuation_status: tts ? tts.evacuation_status : "UNKNOWN",
        plan_state_label: planState,
        calculation_ref: tts?.calculation_ref ?? null,
      };
    });
  }, [dataset, isMockMode, activePlan, isPlanExpired]);

  const filteredHouseholds = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return householdRows.filter((row) => {
      const matchesSearch =
        !q ||
        row.household.household_id.toLowerCase().includes(q) ||
        row.household.village_name.toLowerCase().includes(q) ||
        row.household.zone_id.toLowerCase().includes(q);
      const matchesStatus =
        statusFilter === "ALL" || row.plan_state_label === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [householdRows, searchTerm, statusFilter]);

  if (!activePlan) {
    return (
      <section className="tts-evac-page" aria-label="Evacuation planning">
        <header className="tts-evac-header">
          <div>
            <h2 className="tts-evac-header__title">EVACUATION PLANNING</h2>
            <p className="tts-evac-header__sub">
              Route optimization, population allocation and evacuation scheduling.
            </p>
          </div>
        </header>
        <EmptyState
          title="No engine run loaded"
          description="Launch a scenario to inspect deterministic Time-to-Safety timelines, route previews, and shelter allocations."
        />
      </section>
    );
  }

  return (
    <section
      className="tts-evac-page"
      aria-label="Evacuation planning workspace"
    >
      {/* 1. Compact Editorial Header */}
      <header className="tts-evac-header">
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.75rem",
              flexWrap: "wrap",
            }}
          >
            <h2 className="tts-evac-header__title">EVACUATION PLANNING</h2>
            <LifecycleStatusBadge
              status={activePlan.lifecycle_status}
              invalidated={Boolean(activePlan.invalidated_at)}
            />
            {typeof activePlan.plan_revision === "number" ? (
              <span className="tts-badge tts-badge--neutral mono">
                REV {activePlan.plan_revision}
                {typeof activePlan.world_state_version === "number"
                  ? ` · WS v${activePlan.world_state_version}`
                  : ""}
              </span>
            ) : null}
          </div>
          <p className="tts-evac-header__sub">
            Route optimization, population allocation and evacuation scheduling.
          </p>
        </div>

        <div
          className="tts-evac-tabs"
          role="tablist"
          aria-label="Evacuation planning views"
        >
          {(
            [
              ["overview", "Plan Overview", Route],
              ["allocation", "Allocation", Users],
              ["schedule", "Schedule", CalendarClock],
              ["evidence", "Engine Evidence", Database],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeView === id}
              className={`tts-evac-tab ${
                activeView === id ? "tts-evac-tab--active" : ""
              }`}
              onClick={() => setActiveView(id)}
            >
              <Icon size={14} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {/* Plan Invalidation / Recalculation Delta Notices */}
      {activePlan.invalidated_at ? (
        <div className="tts-callout tts-callout--critical" role="alert">
          <strong>Plan WITHDRAWN ({activePlan.invalidated_at}):</strong> World
          state changed; recalculate scenario and obtain fresh official approval
          before acting on these timelines.
        </div>
      ) : null}

      {previousPlan &&
      previousPlan.scenario_id === activePlan.scenario_id &&
      previousPlan.plan_id !== activePlan.plan_id ? (
        <div className="tts-callout" style={{ fontSize: "0.8rem" }}>
          <strong>
            Recalculation Delta ({previousPlan.plan_id} &rarr;{" "}
            {activePlan.plan_id}):
          </strong>{" "}
          Updated zone evacuation durations and rerouted corridors reflect new
          closures and shelter capacity constraints.
        </div>
      ) : null}

      {/* 2. Primary Metric Strip + Prominent Recalculate Plan Action */}
      <div
        className="tts-evac-metrics"
        role="region"
        aria-label="Evacuation planning metrics"
      >
        <div className="tts-evac-metrics__grid">
          <div className="tts-evac-metric">
            <span className="tts-evac-metric__val">
              {summaryMetrics.totalPopAtRisk !== null
                ? summaryMetrics.totalPopAtRisk.toLocaleString()
                : "N/A"}
            </span>
            <span className="tts-evac-metric__lbl">Population at Risk</span>
          </div>

          <div className="tts-evac-metric">
            <span className="tts-evac-metric__val tts-evac-metric__val--green">
              {summaryMetrics.feasibleCount} / {summaryMetrics.totalZones}
            </span>
            <span className="tts-evac-metric__lbl">
              Feasible Zones ({summaryMetrics.totalAssigned.toLocaleString()} planned)
            </span>
          </div>

          <div className="tts-evac-metric">
            <span
              className={`tts-evac-metric__val ${
                summaryMetrics.totalUnresolved > 0
                  ? "tts-evac-metric__val--orange"
                  : "tts-evac-metric__val--green"
              }`}
            >
              {summaryMetrics.totalUnresolved.toLocaleString()}
            </span>
            <span className="tts-evac-metric__lbl">Unresolved Population</span>
          </div>

          <div className="tts-evac-metric">
            <span className="tts-evac-metric__val">
              {summaryMetrics.assignedSheltersCount}
            </span>
            <span className="tts-evac-metric__lbl">Assigned Shelters</span>
          </div>

          <div className="tts-evac-metric">
            <span className="tts-evac-metric__val">
              {summaryMetrics.maxTts !== null
                ? `${summaryMetrics.maxTts.toFixed(1)} min`
                : "N/A"}
            </span>
            <span className="tts-evac-metric__lbl">
              Max Time-to-Safety (Feasible)
            </span>
          </div>
        </div>

        <button
          type="button"
          className="tts-evac-recalc-btn"
          disabled={isRunningScenario || !onRecalculatePlan}
          onClick={onRecalculatePlan}
        >
          <RefreshCw
            size={15}
            aria-hidden="true"
            className={isRunningScenario ? "tts-spin" : ""}
          />
          {isRunningScenario ? "RECALCULATING..." : "RECALCULATE PLAN"}
        </button>
      </div>

      {/* 3. Main Workspace: Primary Stage + Collapsible Right Plan Inspector */}
      <div
        className={`tts-evac-workspace ${
          inspectorCollapsed ? "tts-evac-workspace--collapsed" : ""
        }`}
      >
        <div className="tts-evac-stage">
          {activeView === "overview" ? (
            <div className="tts-evac-overview">
              {/* Primary Visualization: Horizontal Gantt-Style Evacuation Timeline */}
              <section
                className="tts-evac-timeline-panel"
                aria-label="Time-to-Safety comparison"
              >
                <div className="tts-evac-panel-head">
                  <div>
                    <h3 className="tts-evac-panel-title">
                      EVACUATION TIMELINE (ENG-03)
                    </h3>
                    <span className="tts-evac-panel-sub">
                      Planned phase durations vs hazard arrival deadline (0 &rarr;{" "}
                      {Math.round(summaryMetrics.timelineMaxMinutes)} min). Click
                      a zone to inspect calculations and corridor.
                    </span>
                  </div>

                  <div className="tts-evac-legend" aria-label="Timeline phase legend">
                    <span className="tts-evac-legend__item">
                      <i className="tts-evac-swatch tts-evac-swatch--mob" />
                      Mobilization
                    </span>
                    <span className="tts-evac-legend__item">
                      <i className="tts-evac-swatch tts-evac-swatch--clr" />
                      Clearance
                    </span>
                    <span className="tts-evac-legend__item">
                      <i className="tts-evac-swatch tts-evac-swatch--transit" />
                      Transit
                    </span>
                    <span className="tts-evac-legend__item">
                      <i className="tts-evac-swatch tts-evac-swatch--buf" />
                      Buffer
                    </span>
                    <span className="tts-evac-legend__item">
                      <i className="tts-evac-swatch tts-evac-swatch--impact" />
                      Hazard Arrival
                    </span>
                  </div>
                </div>

                <div className="tts-evac-gantt-list">
                  {zoneModels.map((model) => {
                    const { tts, timing } = model;
                    const isSelected = effectiveZoneId === tts.zone_id;
                    const scaleMax = summaryMetrics.timelineMaxMinutes;
                    const impactPct = Math.min(
                      99,
                      (tts.time_to_impact_minutes / scaleMax) * 100
                    );
                    const mobPct = (tts.mobilization_minutes / scaleMax) * 100;
                    const clrPct = (tts.clearance_minutes / scaleMax) * 100;
                    const transitPct =
                      timing.isTimingAvailable && tts.transit_minutes !== null
                        ? (tts.transit_minutes / scaleMax) * 100
                        : 0;
                    const bufPct =
                      (tts.safety_buffer_minutes / scaleMax) * 100;
                    const marginPct =
                      timing.isTimingAvailable &&
                      tts.safety_margin_minutes !== null &&
                      tts.safety_margin_minutes > 0
                        ? Math.max(
                            0,
                            Math.min(
                              impactPct -
                                (mobPct + clrPct + transitPct + bufPct),
                              (tts.safety_margin_minutes / scaleMax) * 100
                            )
                          )
                        : 0;

                    return (
                      <button
                        key={tts.zone_id}
                        type="button"
                        className={`tts-evac-gantt-row ${
                          isSelected ? "tts-evac-gantt-row--selected" : ""
                        } ${
                          timing.isInfeasible
                            ? "tts-evac-gantt-row--infeasible"
                            : ""
                        }`}
                        onClick={() => {
                          setSelectedZoneId(tts.zone_id);
                          setInspectorCollapsed(false);
                        }}
                      >
                        <div className="tts-evac-gantt-row__top">
                          <div className="tts-evac-gantt-row__id">
                            <strong className="mono">{tts.zone_id}</strong>
                            <span className="tts-evac-gantt-row__name">
                              {model.zoneName}
                            </span>
                            {model.isSplitZone ? (
                              <span className="tts-badge tts-badge--info mono">
                                SPLIT-ZONE ({model.activeAllocations.length} SHELTERS)
                              </span>
                            ) : null}
                          </div>

                          <div className="tts-evac-gantt-row__meta">
                            <span className="mono tts-evac-gantt-row__margin">
                              {timing.hasViableRoute
                                ? "Margin: "
                                : "Feasibility: "}
                              <strong>{timing.marginDisplayLabel}</strong>
                            </span>
                            <ZoneStatusBadge status={tts.evacuation_status} />
                          </div>
                        </div>

                        {/* Horizontal Gantt Track */}
                        <div
                          className="tts-evac-gantt-track"
                          aria-label={`Timeline bar for ${tts.zone_id}`}
                        >
                          {timing.isTimingAvailable &&
                          tts.time_to_safety_minutes !== null ? (
                            <div className="tts-evac-gantt-bars">
                              <span
                                className="tts-evac-seg tts-evac-seg--mob"
                                style={{ width: `${mobPct}%` }}
                                title={`Mobilization: ${tts.mobilization_minutes} min`}
                              />
                              <span
                                className="tts-evac-seg tts-evac-seg--clr"
                                style={{ width: `${clrPct}%` }}
                                title={`Clearance: ${tts.clearance_minutes} min`}
                              />
                              <span
                                className="tts-evac-seg tts-evac-seg--transit"
                                style={{ width: `${transitPct}%` }}
                                title={`Physical Transit: ${tts.transit_minutes} min`}
                              />
                              <span
                                className="tts-evac-seg tts-evac-seg--buf"
                                style={{ width: `${bufPct}%` }}
                                title={`Safety Buffer: ${tts.safety_buffer_minutes} min`}
                              />
                              {marginPct > 0 ? (
                                <span
                                  className="tts-evac-seg tts-evac-seg--margin"
                                  style={{ width: `${marginPct}%` }}
                                  title={`Remaining Margin: ${tts.safety_margin_minutes} min`}
                                />
                              ) : null}
                            </div>
                          ) : (
                            <div className="tts-evac-gantt-unavailable">
                              <span
                                className="tts-evac-seg tts-evac-seg--prep-only"
                                style={{
                                  width: `${Math.min(
                                    impactPct,
                                    mobPct + clrPct + bufPct
                                  )}%`,
                                }}
                                title={`Preparation Baseline Only: ${timing.preparationMinutes.toFixed(1)} min`}
                              />
                              <span className="tts-evac-unavail-label mono">
                                TRANSIT UNAVAILABLE ·{" "}
                                {model.unresolvedPopulation > 0
                                  ? `${model.unresolvedPopulation.toLocaleString()} UNRESOLVED`
                                  : "NO FEASIBLE ROUTE"}
                              </span>
                            </div>
                          )}

                          {/* Vertical Hazard Arrival Marker */}
                          <div
                            className="tts-evac-impact-marker"
                            style={{ left: `${impactPct}%` }}
                            title={`Hazard Arrival: T+${tts.time_to_impact_minutes}m`}
                          >
                            <span className="tts-evac-impact-tag mono">
                              T+{tts.time_to_impact_minutes}m
                            </span>
                          </div>
                        </div>

                        {/* Concise Phase Formula Summary */}
                        <div className="tts-evac-gantt-row__foot">
                          <span className="mono">
                            {timing.isTimingAvailable &&
                            tts.time_to_safety_minutes !== null ? (
                              <>
                                Full Evacuation Duration (
                                {formatNullableMinutes(
                                  tts.time_to_safety_minutes
                                )}{" "}
                                = prep {timing.preparationMinutes.toFixed(1)}m
                                [mob {tts.mobilization_minutes} + clr{" "}
                                {tts.clearance_minutes} + buf{" "}
                                {tts.safety_buffer_minutes}] + transit{" "}
                                {formatNullableMinutes(tts.transit_minutes)})
                              </>
                            ) : (
                              <>
                                Preparation Baseline Only (
                                {timing.preparationMinutes.toFixed(1)}m = mob{" "}
                                {tts.mobilization_minutes} + clr{" "}
                                {tts.clearance_minutes} + buf{" "}
                                {tts.safety_buffer_minutes}; Route Transit:{" "}
                                {timing.transitLabel})
                              </>
                            )}
                          </span>
                          {timing.infeasibilityReason ? (
                            <span className="tts-evac-infeasible-note">
                              Infeasibility Reason: {timing.infeasibilityReason}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Secondary Interactive Route Preview */}
              <section
                className="tts-evac-preview-panel"
                aria-label="Selected zone route preview"
              >
                <div className="tts-evac-panel-head">
                  <div>
                    <h3 className="tts-evac-panel-title">
                      ROUTE PREVIEW · {selectedZone?.tts.zone_id ?? "NONE"}
                    </h3>
                    <span className="tts-evac-panel-sub">
                      {selectedZone?.primaryRoute
                        ? `Primary corridor ${selectedZone.primaryRoute.route_id} -> ${selectedZone.primaryRoute.destination_shelter_id} (${selectedZone.primaryRoute.estimated_transit_minutes} min physical transit)`
                        : "No feasible evacuation corridor available for selected zone."}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="tts-evac-toggle-btn mono"
                    onClick={() => setRoutePreviewOpen((v) => !v)}
                  >
                    {routePreviewOpen ? (
                      <>
                        Hide Map <ChevronUp size={13} aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        Show Map <ChevronDown size={13} aria-hidden="true" />
                      </>
                    )}
                  </button>
                </div>

                {routePreviewOpen ? (
                  routePreviewData && !webglDisabled ? (
                    <div className="tts-evac-map-wrap">
                      <MapLibreVectorCanvas
                        bounds={routePreviewData.bounds}
                        zonesGeoJson={routePreviewData.zonesGeoJson}
                        junctionsGeoJson={routePreviewData.junctionsGeoJson}
                        roadsGeoJson={routePreviewData.roadsGeoJson}
                        routesGeoJson={routePreviewData.routesGeoJson}
                        hazardsGeoJson={routePreviewData.hazardsGeoJson}
                        sheltersGeoJson={routePreviewData.sheltersGeoJson}
                        contextGeoJson={routePreviewData.contextGeoJson}
                        annotations={routePreviewData.annotations}
                        zoomScale={1}
                        compactHeight={290}
                        onWebGLUnsupported={() => setWebglDisabled(true)}
                        ariaLabel={`Secondary route preview for ${selectedZone?.tts.zone_id ?? "zone"}`}
                      />
                    </div>
                  ) : (
                    <div className="tts-evac-preview-fallback">
                      <div className="tts-evac-preview-fallback__grid">
                        <div>
                          <div className="tts-evac-kv-label">ORIGIN ZONE</div>
                          <div className="mono">
                            {selectedZone?.tts.zone_id} ·{" "}
                            {selectedZone?.zoneName}
                          </div>
                        </div>
                        <div>
                          <div className="tts-evac-kv-label">
                            ASSIGNED SHELTER(S)
                          </div>
                          <div className="mono">
                            {selectedZone &&
                            selectedZone.activeAllocations.length > 0
                              ? selectedZone.activeAllocations
                                  .map(
                                    (a) =>
                                      `${a.shelter_id} (${a.assigned_population.toLocaleString()})`
                                  )
                                  .join(", ")
                              : "UNASSIGNED"}
                          </div>
                        </div>
                        <div>
                          <div className="tts-evac-kv-label">
                            CANDIDATE CORRIDORS
                          </div>
                          <div className="mono">
                            {selectedZone && selectedZone.routes.length > 0
                              ? selectedZone.routes
                                  .map(
                                    (r) =>
                                      `${r.route_id} [${
                                        r.is_available ? "OPEN" : "BLOCKED"
                                      }]`
                                  )
                                  .join(" · ")
                              : "No routes recorded"}
                          </div>
                        </div>
                      </div>
                    </div>
                  )
                ) : null}
              </section>
            </div>
          ) : activeView === "allocation" ? (
            /* 4. Allocation View */
            <div
              className="tts-evac-subview"
              aria-label="Population allocation table"
            >
              <div className="tts-evac-panel-head">
                <div>
                  <h3 className="tts-evac-panel-title">
                    POPULATION &amp; SHELTER ALLOCATION (ENG-04)
                  </h3>
                  <span className="tts-evac-panel-sub">
                    Planned resident allocations per zone and certified shelter.
                    Split zones require zone-specific shelter dispatch; not all
                    residents follow the same route.
                  </span>
                </div>
              </div>

              <div className="tts-table-wrap">
                <table className="tts-table">
                  <thead>
                    <tr>
                      <th>Zone</th>
                      <th>Zone Population</th>
                      <th>Assigned Shelters</th>
                      <th>Allocated Residents</th>
                      <th>Remaining Capacity</th>
                      <th>Unresolved Residents</th>
                      <th>Allocation Note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {zoneModels.map((model) => {
                      const remainingCap = model.activeAllocations.reduce(
                        (sum, a) =>
                          sum +
                          Math.max(
                            0,
                            a.shelter_available_capacity - a.assigned_population
                          ),
                        0
                      );
                      return (
                        <tr
                          key={model.tts.zone_id}
                          className={
                            effectiveZoneId === model.tts.zone_id
                              ? "tts-evac-row-selected"
                              : ""
                          }
                          style={{ cursor: "pointer" }}
                          onClick={() => {
                            setSelectedZoneId(model.tts.zone_id);
                            setInspectorCollapsed(false);
                          }}
                        >
                          <td>
                            <strong className="mono">{model.tts.zone_id}</strong>
                            <div
                              style={{
                                fontSize: "0.74rem",
                                color: "var(--tts-muted-grey)",
                              }}
                            >
                              {model.zoneName}
                            </div>
                          </td>
                          <td className="mono">
                            {model.population !== null
                              ? model.population.toLocaleString()
                              : "N/A"}
                          </td>
                          <td className="mono">
                            {model.activeAllocations.length > 0 ? (
                              model.activeAllocations.map((a) => (
                                <div key={a.shelter_id}>
                                  {a.shelter_id} (
                                  {a.assigned_population.toLocaleString()})
                                </div>
                              ))
                            ) : (
                              <span style={{ color: "var(--tts-muted-grey)" }}>
                                None
                              </span>
                            )}
                          </td>
                          <td className="mono">
                            {model.assignedPopulation.toLocaleString()}
                          </td>
                          <td className="mono">
                            {model.activeAllocations.length > 0
                              ? remainingCap.toLocaleString()
                              : "N/A"}
                          </td>
                          <td
                            className="mono"
                            style={{
                              color:
                                model.unresolvedPopulation > 0
                                  ? "var(--tts-signal-orange)"
                                  : "var(--tts-safe-green)",
                              fontWeight: 600,
                            }}
                          >
                            {model.unresolvedPopulation.toLocaleString()}
                          </td>
                          <td>
                            {model.isSplitZone ? (
                              <span className="tts-badge tts-badge--info">
                                SPLIT-ZONE · MULTI-ROUTE
                              </span>
                            ) : model.unresolvedPopulation > 0 ? (
                              <span className="tts-badge tts-badge--critical">
                                UNRESOLVED OVERFLOW
                              </span>
                            ) : (
                              <span className="tts-badge tts-badge--verified">
                                SINGLE SHELTER PLANNED
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : activeView === "schedule" ? (
            /* 5. Schedule View (Waves + Household Registry) */
            <div
              className="tts-evac-subview"
              aria-label="Evacuation waves and schedule"
            >
              <div className="tts-evac-panel-head">
                <div>
                  <h3 className="tts-evac-panel-title">
                    EVACUATION WAVE SCHEDULE
                  </h3>
                  <span className="tts-evac-panel-sub">
                    Sequenced staging offsets and target shelters derived from
                    deterministic wave planning.
                  </span>
                </div>
              </div>

              {activePlan.evacuation_waves.length === 0 ? (
                <EmptyState
                  title="No evacuation waves scheduled"
                  description="No feasible evacuation waves were generated for this scenario state."
                />
              ) : (
                <div className="tts-evac-waves">
                  {activePlan.evacuation_waves.map((wave) => (
                    <div key={wave.wave_number} className="tts-evac-wave-card">
                      <div className="tts-evac-wave-card__top">
                        <span className="tts-chief-pill tts-chief-pill--green">
                          WAVE {wave.wave_number} · T+
                          {wave.staging_start_offset_minutes}m
                        </span>
                        <span className="mono" style={{ fontSize: "0.74rem" }}>
                          Zones: {wave.zone_ids.join(", ")} &rarr; Shelters:{" "}
                          {wave.target_shelter_ids.join(", ")}
                        </span>
                      </div>
                      <p className="tts-evac-wave-card__desc">
                        {wave.instruction_summary}
                      </p>
                      <div
                        className="mono"
                        style={{
                          fontSize: "0.7rem",
                          color: "var(--tts-muted-grey)",
                        }}
                      >
                        Refs: {wave.calculation_refs.join(", ")}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <section
                className="tts-evac-hh-section"
                aria-label="Household evacuation registry"
              >
                <div className="tts-evac-panel-head">
                  <h3 className="tts-evac-panel-title">
                    Household Evacuation Registry
                  </h3>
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
                    description="The current /api/v1 contract emits zone-level deterministic results (zone_tts_results, route_assessments, shelter_allocations). Synthetic household fixtures are excluded in integrated mode."
                  />
                ) : (
                  <>
                    <div className="tts-form-row">
                      <div className="tts-form-group">
                        <label className="tts-label" htmlFor="hh-search-input">
                          <Search size={13} aria-hidden="true" /> Search
                          Household or Village
                        </label>
                        <input
                          id="hh-search-input"
                          className="tts-input"
                          type="search"
                          placeholder="HH-BAY-101, Sonapur Char..."
                          value={searchTerm}
                          onChange={(e) => setSearchTerm(e.target.value)}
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
                          onChange={(e) => setStatusFilter(e.target.value)}
                        >
                          <option value="ALL">All States</option>
                          <option value="PENDING_APPROVAL">
                            Pending Approval
                          </option>
                          <option value="APPROVED">Approved</option>
                          <option value="BLOCKED">Safety Blocked</option>
                          <option value="INFEASIBLE">Infeasible</option>
                          <option value="EXPIRED">Expired</option>
                          <option value="UNKNOWN">Unknown</option>
                        </select>
                      </div>
                    </div>

                    <div className="tts-table-wrap">
                      <table className="tts-table">
                        <thead>
                          <tr>
                            <th>Household</th>
                            <th>Village / Zone</th>
                            <th>Size</th>
                            <th>Shelter</th>
                            <th>Route / Transit</th>
                            <th>Prep Margin</th>
                            <th>State</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredHouseholds.map((row) => (
                            <tr key={row.household.household_id}>
                              <td className="mono">
                                {row.household.household_id}
                              </td>
                              <td>
                                {row.household.village_name}
                                <div
                                  className="mono"
                                  style={{ fontSize: "0.72rem" }}
                                >
                                  {row.household.zone_id}
                                </div>
                              </td>
                              <td className="mono">
                                {row.household.member_count}
                              </td>
                              <td className="mono">
                                {row.assigned_shelter_id ?? "UNASSIGNED"}
                              </td>
                              <td className="mono">
                                {row.route_id
                                  ? `${row.route_id} (${
                                      row.route_feasible ? "OPEN" : "BLOCKED"
                                    }, ${
                                      row.estimated_travel_minutes !== null
                                        ? `${row.estimated_travel_minutes}m`
                                        : "Unavailable"
                                    })`
                                  : "Unavailable"}
                              </td>
                              <td className="mono">
                                {row.preparation_margin_minutes !== null
                                  ? `${row.preparation_margin_minutes.toFixed(1)} min`
                                  : "Infeasible"}
                              </td>
                              <td>
                                <span className="tts-badge tts-badge--neutral">
                                  {row.plan_state_label}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            </div>
          ) : (
            /* 6. Engine Evidence View */
            <div
              className="tts-evac-subview"
              aria-label="Engine calculation evidence"
            >
              <div className="tts-evac-panel-head">
                <div>
                  <h3 className="tts-evac-panel-title">
                    DETERMINISTIC COMPUTATIONAL EVIDENCE (ENG-01 .. ENG-04)
                  </h3>
                  <span className="tts-evac-panel-sub">
                    Verifiable engine versions, calculation references, and input
                    digests recorded for plan {activePlan.plan_id}.
                  </span>
                </div>
              </div>

              <div className="tts-chief-accordions">
                {activePlan.engine_receipts.map((rec, idx) => {
                  const meta = ENGINE_DESCRIPTIONS[rec.engine_id] ?? {
                    title: rec.engine_id,
                    summary: "Deterministic computational receipt.",
                  };
                  return (
                    <details
                      key={rec.engine_run_id}
                      className="tts-chief-acc"
                      open={idx === 0}
                    >
                      <summary>
                        <Cpu size={14} aria-hidden="true" />
                        <span>{meta.title}</span>
                        <span
                          className="mono"
                          style={{
                            marginLeft: "0.5rem",
                            color: "var(--tts-safe-green)",
                            fontSize: "0.7rem",
                          }}
                        >
                          {rec.engine_run_id} (v{rec.engine_version})
                        </span>
                      </summary>
                      <div className="tts-chief-acc__body">
                        <div>{meta.summary}</div>
                        <div className="tts-chief-kv-list">
                          <div className="tts-chief-kv">
                            <span>Calculation Reference</span>
                            <strong className="mono">{rec.engine_run_id}</strong>
                          </div>
                          <div className="tts-chief-kv">
                            <span>Engine Version</span>
                            <strong className="mono">
                              v{rec.engine_version}
                            </strong>
                          </div>
                          <div className="tts-chief-kv">
                            <span>Deterministic Execution</span>
                            <strong className="mono">
                              {rec.deterministic ? "true" : "false"}
                            </strong>
                          </div>
                          <div className="tts-chief-kv">
                            <span>Computed At</span>
                            <strong className="mono">{rec.computed_at}</strong>
                          </div>
                          <div className="tts-chief-kv">
                            <span>Input Digest</span>
                            <strong className="mono">{rec.input_digest}</strong>
                          </div>
                        </div>
                      </div>
                    </details>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* 7. Collapsible Right-Side Plan Inspector */}
        {inspectorCollapsed ? (
          <aside
            className="tts-chief-inspector tts-chief-inspector--collapsed"
            aria-label="Plan inspector (collapsed)"
          >
            <button
              type="button"
              className="tts-opmap-icon-btn"
              aria-label="Expand plan inspector"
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
            className="tts-chief-inspector"
            aria-label="Plan inspector"
          >
            <div className="tts-chief-inspector__head">
              <span className="tts-chief-inspector__title">PLAN INSPECTOR</span>
              <button
                type="button"
                className="tts-opmap-icon-btn"
                aria-label="Collapse plan inspector"
                onClick={() => setInspectorCollapsed(true)}
              >
                <PanelRightClose size={15} aria-hidden="true" />
              </button>
            </div>

            {selectedZone ? (
              <div className="tts-chief-insp__body">
                <div className="tts-chief-insp__hero">
                  <div className="tts-chief-insp__hero-left">
                    <span
                      className={`tts-chief-insp__icon ${
                        selectedZone.timing.isInfeasible
                          ? ""
                          : "tts-chief-insp__icon--shield"
                      }`}
                    >
                      <MapPin size={17} aria-hidden="true" />
                    </span>
                    <div>
                      <div className="tts-chief-insp__name">
                        {selectedZone.tts.zone_id}
                      </div>
                      <div className="tts-chief-insp__sub">
                        {selectedZone.zoneName} · {selectedZone.hazardLevel}
                      </div>
                    </div>
                  </div>
                  <ZoneStatusBadge status={selectedZone.tts.evacuation_status} />
                </div>

                <div className="tts-chief-kv-list">
                  <div className="tts-chief-kv">
                    <span>Population</span>
                    <strong className="mono">
                      {selectedZone.population !== null
                        ? selectedZone.population.toLocaleString()
                        : "N/A"}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Vulnerable Population</span>
                    <strong className="mono">
                      {selectedZone.vulnerablePopulation !== null
                        ? selectedZone.vulnerablePopulation.toLocaleString()
                        : "N/A"}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Assigned Population</span>
                    <strong className="mono">
                      {selectedZone.assignedPopulation.toLocaleString()}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Unresolved Population</span>
                    <strong
                      className="mono"
                      style={{
                        color:
                          selectedZone.unresolvedPopulation > 0
                            ? "var(--tts-signal-orange)"
                            : "var(--tts-safe-green)",
                      }}
                    >
                      {selectedZone.unresolvedPopulation.toLocaleString()}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Assigned Shelters</span>
                    <strong className="mono">
                      {selectedZone.activeAllocations.length > 0
                        ? selectedZone.activeAllocations
                            .map((a) => a.shelter_id)
                            .join(", ")
                        : "None"}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Time-to-Safety</span>
                    <strong className="mono">
                      {formatNullableMinutes(
                        selectedZone.tts.time_to_safety_minutes
                      )}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Hazard Arrival</span>
                    <strong className="mono">
                      T+{selectedZone.tts.time_to_impact_minutes} min
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Safety Margin</span>
                    <strong
                      className="mono"
                      style={{
                        color: selectedZone.timing.isInfeasible
                          ? "var(--tts-signal-orange)"
                          : "var(--tts-safe-green)",
                      }}
                    >
                      {selectedZone.timing.marginDisplayLabel}
                    </strong>
                  </div>
                  <div className="tts-chief-kv">
                    <span>Evacuation Feasibility</span>
                    <strong>
                      {selectedZone.timing.isInfeasible
                        ? "Infeasible (Shelter-in-Place)"
                        : "Feasible"}
                    </strong>
                  </div>
                </div>

                {/* Expandable Technical Sections */}
                <div className="tts-chief-accordions">
                  <details className="tts-chief-acc" open>
                    <summary>
                      <Calculator size={14} aria-hidden="true" />
                      Time-to-Safety Breakdown (ENG-03)
                    </summary>
                    <div className="tts-chief-acc__body">
                      <div className="mono" style={{ color: "var(--tts-warm-white)" }}>
                        Time-to-Safety = Mobilization + Clearance + Transit + Safety Buffer
                      </div>
                      <div className="mono">
                        {selectedZone.tts.mobilization_minutes}m +{" "}
                        {selectedZone.tts.clearance_minutes}m +{" "}
                        {selectedZone.tts.transit_minutes !== null
                          ? `${selectedZone.tts.transit_minutes}m`
                          : "Unavailable"}{" "}
                        + {selectedZone.tts.safety_buffer_minutes}m ={" "}
                        {formatNullableMinutes(
                          selectedZone.tts.time_to_safety_minutes
                        )}
                      </div>
                      <div className="mono" style={{ color: "var(--tts-warm-white)" }}>
                        Safety Margin = Hazard Arrival − Time-to-Safety
                      </div>
                      <div className="mono">
                        {selectedZone.tts.time_to_impact_minutes}m −{" "}
                        {formatNullableMinutes(
                          selectedZone.tts.time_to_safety_minutes
                        )}{" "}
                        = {selectedZone.timing.marginDisplayLabel}
                      </div>
                      <div>
                        Physical travel time (
                        <span className="mono">
                          {formatNullableMinutes(
                            selectedZone.tts.transit_minutes
                          )}
                        </span>
                        ) is distinct from total Time-to-Safety, which adds
                        mobilization, clearance, and the{" "}
                        <span className="mono">
                          {selectedZone.tts.safety_buffer_minutes}m
                        </span>{" "}
                        safety buffer.
                      </div>
                    </div>
                  </details>

                  <details className="tts-chief-acc">
                    <summary>
                      <Route size={14} aria-hidden="true" />
                      Route Details ({selectedZone.routes.length})
                    </summary>
                    <div className="tts-chief-acc__body mono">
                      {selectedZone.routes.length === 0 ? (
                        <div>No candidate routes recorded.</div>
                      ) : (
                        selectedZone.routes.map((r) => (
                          <div
                            key={r.route_id}
                            style={{
                              paddingBottom: "0.35rem",
                              borderBottom:
                                "1px solid rgba(242,241,235,0.08)",
                            }}
                          >
                            <div>
                              <strong>{r.route_id}</strong> &rarr;{" "}
                              {r.destination_shelter_id} [
                              {r.is_available ? "OPEN" : "BLOCKED"}]
                            </div>
                            <div>
                              {r.total_distance_km} km ·{" "}
                              {r.estimated_transit_minutes} min · Segments:{" "}
                              {r.segment_ids.join(" -> ")}
                            </div>
                            {r.blocked_segments.length > 0 ? (
                              <div style={{ color: "var(--tts-signal-orange)" }}>
                                Blocked: {r.blocked_segments.join(", ")}
                              </div>
                            ) : null}
                          </div>
                        ))
                      )}
                    </div>
                  </details>

                  <details className="tts-chief-acc">
                    <summary>
                      <GitBranch size={14} aria-hidden="true" />
                      Shelter Allocation ({selectedZone.activeAllocations.length})
                    </summary>
                    <div className="tts-chief-acc__body">
                      {selectedZone.isSplitZone ? (
                        <div className="tts-callout" style={{ fontSize: "0.72rem" }}>
                          Split-zone allocation: residents are distributed across{" "}
                          {selectedZone.activeAllocations.length} shelters; do not
                          assume every resident follows the same route.
                        </div>
                      ) : null}
                      {selectedZone.allocations.map((a) => (
                        <div key={`${a.zone_id}-${a.shelter_id}`} className="mono">
                          <strong>{a.shelter_id}</strong>: {a.assigned_population.toLocaleString()}{" "}
                          assigned / {a.shelter_available_capacity.toLocaleString()}{" "}
                          cap ({Math.round(a.utilization_ratio * 100)}%)
                          {a.unassigned_overflow > 0
                            ? ` · Overflow ${a.unassigned_overflow.toLocaleString()}`
                            : ""}
                        </div>
                      ))}
                    </div>
                  </details>

                  {selectedZone.timing.infeasibilityReason ? (
                    <details className="tts-chief-acc" open>
                      <summary>
                        <AlertTriangle size={14} aria-hidden="true" />
                        Infeasibility Reasons
                      </summary>
                      <div
                        className="tts-chief-acc__body"
                        style={{ color: "var(--tts-signal-orange)" }}
                      >
                        {selectedZone.timing.infeasibilityReason}
                      </div>
                    </details>
                  ) : null}

                  <details className="tts-chief-acc">
                    <summary>
                      <Activity size={14} aria-hidden="true" />
                      Engine Receipts
                    </summary>
                    <div className="tts-chief-acc__body mono">
                      <div>ENG-03: {selectedZone.tts.calculation_ref}</div>
                      {selectedZone.primaryRoute ? (
                        <div>
                          ENG-02: {selectedZone.primaryRoute.calculation_ref}
                        </div>
                      ) : null}
                      {selectedZone.activeAllocations.map((a) => (
                        <div key={a.shelter_id}>
                          ENG-04 ({a.shelter_id}): {a.calculation_ref}
                        </div>
                      ))}
                    </div>
                  </details>
                </div>

                {/* Independent Safety Gate Reminder */}
                <div className="tts-chief-safety-notice">
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "0.4rem",
                      fontWeight: 600,
                    }}
                  >
                    {activePlan.safety_verification.passed ? (
                      <ShieldCheck size={14} aria-hidden="true" />
                    ) : (
                      <ShieldAlert size={14} aria-hidden="true" />
                    )}
                    <span>
                      Safety Gate:{" "}
                      {activePlan.safety_verification.passed
                        ? "PASSED"
                        : "BLOCKED"}
                    </span>
                  </div>
                  <div>
                    Planned assignments remain subject to authorized human
                    official approval before publication.
                  </div>
                </div>
              </div>
            ) : null}
          </aside>
        )}
      </div>
    </section>
  );
}
