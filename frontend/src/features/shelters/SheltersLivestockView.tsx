import {
  AlertTriangle,
  BarChart3,
  Building2,
  Database,
  GitBranch,
  HeartPulse,
  Package,
  PanelRightClose,
  PanelRightOpen,
  PawPrint,
  RefreshCw,
  Route,
  Zap,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  LivestockPlan,
  RouteAssessment,
  ShelterAllocation,
} from "../../types/contracts";

export interface SheltersLivestockViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  isMockMode: boolean;
  isRunningScenario?: boolean;
  onRecalculatePlan?: () => void;
}

type ShelterTab = "allocation" | "status" | "resources" | "livestock";

function LivestockResults({ plan }: { plan: LivestockPlan }) {
  const facilities = new Map(plan.holding_facilities.map((yard) => [yard.facility_id, yard]));
  return (
    <>
      <div className="tts-table-wrap">
        <table className="tts-table" aria-label="Synthetic herd movements">
          <thead>
            <tr><th>Group</th><th>Animals</th><th>Holding yard</th><th>Route</th><th>Timing or constraint</th></tr>
          </thead>
          <tbody>
            {plan.movements.map((move) => (
              <tr key={move.group_id}>
                <td>{move.group_id}<div className="mono">{move.zone_id}</div></td>
                <td>{move.head_count.toLocaleString()} {move.animal_type}</td>
                <td>{move.facility_id ? facilities.get(move.facility_id)?.name : "Unresolved"}</td>
                <td className="mono">{move.segment_ids.length ? move.segment_ids.join(" → ") : "—"}</td>
                <td>{move.unresolved_reason ?? `T+${move.departure_minutes} → T+${move.arrival_minutes} min`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="tts-table-wrap">
        <table className="tts-table" aria-label="Holding yard resources">
          <thead>
            <tr><th>Holding yard</th><th>Animals / places</th><th>Fodder kg / day</th><th>Water L / day</th></tr>
          </thead>
          <tbody>
            {plan.holding_facilities.map((yard) => (
              <tr key={yard.facility_id}>
                <td>{yard.name}</td>
                <td>{yard.assigned_heads} / {yard.head_capacity}</td>
                <td>{yard.fodder_used_kg.toLocaleString()} / {yard.fodder_capacity_kg.toLocaleString()}</td>
                <td>{yard.water_used_l.toLocaleString()} / {yard.water_capacity_l.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

interface ShelterRecord {
  shelterId: string;
  name: string;
  availableCapacity: number;
  assignedPopulation: number;
  remainingCapacity: number;
  utilizationPct: number;
  isAtCapacity: boolean;
  isHighUtilization: boolean;
  allocations: ShelterAllocation[];
  assignedZoneIds: string[];
  hasMedicalSupport: boolean | null;
  hasBackupPower: boolean | null;
  routes: RouteAssessment[];
  calculationRefs: string[];
}

interface ZoneFlowNode {
  zoneId: string;
  name: string;
  assignedPopulation: number;
  unresolvedPopulation: number;
  totalPopulation: number;
  allocations: ShelterAllocation[];
}

export function SheltersLivestockView({
  dataset,
  activePlan,
  isMockMode,
  isRunningScenario = false,
  onRecalculatePlan,
}: SheltersLivestockViewProps) {
  const livestock = activePlan?.livestock_plan;
  const livestockSummary = activePlan?.division_assessments.find((division) => division.division_id === "DIV-03")?.summary;
  const [activeTab, setActiveTab] = useState<ShelterTab>("allocation");
  const [selectedShelterId, setSelectedShelterId] = useState<string | null>(
    null
  );
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [inspectorCollapsed, setInspectorCollapsed] = useState(false);

  const topology = useMemo(
    () => (activePlan ? getScenarioTopology(activePlan.scenario_id) : null),
    [activePlan]
  );

  // Dynamically derive all shelters from backend allocations + matched topology/mock metadata
  const shelters: ShelterRecord[] = useMemo(() => {
    if (!activePlan) return [];

    const idSet = new Set<string>();
    for (const alloc of activePlan.shelter_allocations) {
      if (alloc.shelter_id && alloc.shelter_id !== "NONE") {
        idSet.add(alloc.shelter_id);
      }
    }
    if (topology) {
      for (const s of topology.shelters) {
        idSet.add(s.shelter_id);
      }
    } else if (isMockMode && dataset) {
      for (const s of dataset.shelters.filter((x) => x.shelter_kind === "HUMAN")) {
        idSet.add(s.shelter_id);
      }
    }

    return Array.from(idSet).map((shelterId) => {
      const allocs = activePlan.shelter_allocations.filter(
        (a) => a.shelter_id === shelterId
      );
      const topoShelter = topology?.shelters.find(
        (s) => s.shelter_id === shelterId
      );
      const mockShelter = isMockMode
        ? dataset?.shelters.find((s) => s.shelter_id === shelterId)
        : undefined;

      const assignedPopulation = allocs.reduce(
        (sum, a) => sum + a.assigned_population,
        0
      );
      const allocCapacity = allocs.reduce(
        (maxVal, a) => Math.max(maxVal, a.shelter_available_capacity),
        0
      );
      const availableCapacity =
        allocCapacity > 0
          ? allocCapacity
          : topoShelter?.available_capacity ??
            (mockShelter
              ? Math.max(
                  0,
                  mockShelter.total_capacity - mockShelter.occupied_capacity
                )
              : 0);

      const remainingCapacity = Math.max(
        0,
        availableCapacity - assignedPopulation
      );
      const utilizationPct =
        availableCapacity > 0
          ? Math.min(100, Math.round((assignedPopulation / availableCapacity) * 100))
          : 0;

      const routes = activePlan.route_assessments.filter(
        (r) => r.destination_shelter_id === shelterId
      );

      return {
        shelterId,
        name: topoShelter?.name ?? mockShelter?.name ?? shelterId,
        availableCapacity,
        assignedPopulation,
        remainingCapacity,
        utilizationPct,
        isAtCapacity: availableCapacity > 0 && remainingCapacity === 0,
        isHighUtilization: utilizationPct >= 85,
        allocations: allocs,
        assignedZoneIds: Array.from(
          new Set(
            allocs
              .filter((a) => a.assigned_population > 0)
              .map((a) => a.zone_id)
          )
        ),
        hasMedicalSupport:
          topoShelter?.has_medical_support ??
          mockShelter?.has_medical_support ??
          null,
        hasBackupPower:
          topoShelter?.has_backup_power ??
          mockShelter?.has_backup_power ??
          null,
        routes,
        calculationRefs: Array.from(
          new Set(allocs.map((a) => a.calculation_ref))
        ),
      };
    });
  }, [activePlan, topology, dataset, isMockMode]);

  // Dynamically derive zone flow nodes for the interactive Sankey diagram
  const zoneNodes: ZoneFlowNode[] = useMemo(() => {
    if (!activePlan) return [];
    const zoneIds = Array.from(
      new Set([
        ...activePlan.zone_tts_results.map((z) => z.zone_id),
        ...activePlan.shelter_allocations.map((a) => a.zone_id),
      ])
    );

    return zoneIds.map((zoneId) => {
      const allocs = activePlan.shelter_allocations.filter(
        (a) => a.zone_id === zoneId
      );
      const assignedPopulation = allocs.reduce(
        (sum, a) => sum + a.assigned_population,
        0
      );
      const unresolvedPopulation = allocs.reduce(
        (maxVal, a) => Math.max(maxVal, a.unassigned_overflow),
        0
      );
      const topoZone = topology?.zones.find((z) => z.zone_id === zoneId);
      const mockZone = isMockMode
        ? dataset?.zones.find((z) => z.zone_id === zoneId)
        : undefined;
      return {
        zoneId,
        name: topoZone?.name ?? mockZone?.name ?? zoneId,
        assignedPopulation,
        unresolvedPopulation,
        totalPopulation:
          topoZone?.population ?? assignedPopulation + unresolvedPopulation,
        allocations: allocs.filter(
          (a) => a.assigned_population > 0 && a.shelter_id !== "NONE"
        ),
      };
    });
  }, [activePlan, topology, dataset, isMockMode]);

  // Aggregate metrics strictly from calculated backend data
  const metrics = useMemo(() => {
    const totalCapacity = shelters.reduce(
      (sum, s) => sum + s.availableCapacity,
      0
    );
    const totalAssigned = shelters.reduce(
      (sum, s) => sum + s.assignedPopulation,
      0
    );
    const remainingCapacity = Math.max(0, totalCapacity - totalAssigned);
    const totalUnresolved = zoneNodes.reduce(
      (sum, z) => sum + z.unresolvedPopulation,
      0
    );
    const medicalKnown = shelters.filter((s) => s.hasMedicalSupport !== null);
    const medicalCount = shelters.filter((s) => s.hasMedicalSupport === true).length;
    const powerKnown = shelters.filter((s) => s.hasBackupPower !== null);
    const powerCount = shelters.filter((s) => s.hasBackupPower === true).length;

    return {
      totalCapacity,
      totalAssigned,
      remainingCapacity,
      totalUnresolved,
      shelterCount: shelters.length,
      medicalKnownCount: medicalKnown.length,
      medicalCount,
      powerKnownCount: powerKnown.length,
      powerCount,
    };
  }, [shelters, zoneNodes]);

  const effectiveShelterId = useMemo(() => {
    if (
      selectedShelterId &&
      shelters.some((s) => s.shelterId === selectedShelterId)
    ) {
      return selectedShelterId;
    }
    return shelters[0]?.shelterId ?? null;
  }, [selectedShelterId, shelters]);

  useEffect(() => {
    if (effectiveShelterId && effectiveShelterId !== selectedShelterId) {
      setSelectedShelterId(effectiveShelterId);
    }
  }, [effectiveShelterId, selectedShelterId]);

  const selectedShelter = useMemo(
    () => shelters.find((s) => s.shelterId === effectiveShelterId) ?? null,
    [shelters, effectiveShelterId]
  );

  // Build SVG Sankey geometry dynamically for arbitrary zone/shelter counts
  const sankeyLayout = useMemo(() => {
    const hasUnresolved = metrics.totalUnresolved > 0;
    const rightCount = shelters.length + (hasUnresolved ? 1 : 0);
    const maxRows = Math.max(zoneNodes.length, rightCount, 2);
    const rowHeight = 68;
    const padY = 18;
    const svgHeight = Math.max(240, maxRows * rowHeight + padY * 2);
    const svgWidth = 640;
    const leftX = 12;
    const nodeW = 190;
    const nodeH = 50;
    const rightX = svgWidth - nodeW - 12;

    const leftPositions = zoneNodes.map((z, idx) => {
      const step = (svgHeight - padY * 2) / Math.max(zoneNodes.length, 1);
      const y = padY + idx * step + (step - nodeH) / 2;
      return { ...z, x: leftX, y, w: nodeW, h: nodeH, cy: y + nodeH / 2 };
    });

    const rightItems: Array<{
      id: string;
      label: string;
      sublabel: string;
      isUnresolved: boolean;
      value: number;
    }> = [
      ...shelters.map((s) => ({
        id: s.shelterId,
        label: s.name,
        sublabel: `${s.assignedPopulation.toLocaleString()} / ${s.availableCapacity.toLocaleString()}`,
        isUnresolved: false,
        value: s.assignedPopulation,
      })),
      ...(hasUnresolved
        ? [
            {
              id: "__UNRESOLVED__",
              label: `UNRESOLVED (${metrics.totalUnresolved.toLocaleString()})`,
              sublabel: "No reachable capacity",
              isUnresolved: true,
              value: metrics.totalUnresolved,
            },
          ]
        : []),
    ];

    const rightPositions = rightItems.map((item, idx) => {
      const step = (svgHeight - padY * 2) / Math.max(rightItems.length, 1);
      const y = padY + idx * step + (step - nodeH) / 2;
      return { ...item, x: rightX, y, w: nodeW, h: nodeH, cy: y + nodeH / 2 };
    });

    const maxFlowVal = Math.max(
      1,
      ...zoneNodes.flatMap((z) => [
        ...z.allocations.map((a) => a.assigned_population),
        z.unresolvedPopulation,
      ])
    );

    const links: Array<{
      id: string;
      fromId: string;
      toId: string;
      value: number;
      isUnresolved: boolean;
      strokeWidth: number;
      path: string;
    }> = [];

    for (const lp of leftPositions) {
      for (const alloc of lp.allocations) {
        const rp = rightPositions.find((r) => r.id === alloc.shelter_id);
        if (!rp) continue;
        const x1 = lp.x + lp.w;
        const y1 = lp.cy;
        const x2 = rp.x;
        const y2 = rp.cy;
        const cx = (x1 + x2) / 2;
        const strokeWidth = Math.max(
          5,
          Math.min(26, (alloc.assigned_population / maxFlowVal) * 24)
        );
        links.push({
          id: `${lp.zoneId}->${rp.id}`,
          fromId: lp.zoneId,
          toId: rp.id,
          value: alloc.assigned_population,
          isUnresolved: false,
          strokeWidth,
          path: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
        });
      }

      if (lp.unresolvedPopulation > 0) {
        const rp = rightPositions.find((r) => r.id === "__UNRESOLVED__");
        if (rp) {
          const x1 = lp.x + lp.w;
          const y1 = lp.cy;
          const x2 = rp.x;
          const y2 = rp.cy;
          const cx = (x1 + x2) / 2;
          const strokeWidth = Math.max(
            5,
            Math.min(26, (lp.unresolvedPopulation / maxFlowVal) * 24)
          );
          links.push({
            id: `${lp.zoneId}->__UNRESOLVED__`,
            fromId: lp.zoneId,
            toId: "__UNRESOLVED__",
            value: lp.unresolvedPopulation,
            isUnresolved: true,
            strokeWidth,
            path: `M ${x1} ${y1} C ${cx} ${y1}, ${cx} ${y2}, ${x2} ${y2}`,
          });
        }
      }
    }

    return { svgWidth, svgHeight, leftPositions, rightPositions, links };
  }, [zoneNodes, shelters, metrics.totalUnresolved]);

  return (
    <section
      className="tts-shlt-page"
      aria-label="Shelters and resources workspace"
    >
      {/* 1. Compact Editorial Header */}
      <header className="tts-shlt-header">
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.7rem",
              flexWrap: "wrap",
            }}
          >
            <h2 className="tts-shlt-header__title">SHELTERS &amp; RESOURCES</h2>
            {activePlan ? (
              <LifecycleStatusBadge
                status={activePlan.lifecycle_status}
                invalidated={Boolean(activePlan.invalidated_at)}
              />
            ) : null}
            <span className="tts-badge tts-badge--info mono">
              {isMockMode ? "MOCK DIRECTORY + ENG-04" : "API ALLOCATIONS ONLY"}
            </span>
          </div>
          <p className="tts-shlt-header__sub">
            Population allocation, shelter capacity and resource readiness.
          </p>
        </div>

        <div
          className="tts-evac-tabs"
          role="tablist"
          aria-label="Shelters and resources views"
        >
          {(
            [
              ["allocation", "Allocation", GitBranch],
              ["status", "Shelter Status", BarChart3],
              ["resources", "Resources", Package],
              ["livestock", "Livestock", PawPrint],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={activeTab === id}
              className={`tts-evac-tab ${
                activeTab === id ? "tts-evac-tab--active" : ""
              }`}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={14} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
      </header>

      {activePlan?.invalidated_at ? (
        <div className="tts-callout tts-callout--critical" role="alert">
          <strong>Plan WITHDRAWN ({activePlan.invalidated_at}):</strong> Shelter
          assignments from this invalidated plan must not be used until
          recalculated.
        </div>
      ) : null}

      {!activePlan ? (
        <EmptyState
          title="No shelter allocations loaded"
          description="Launch a scenario to inspect deterministic ENG-04 shelter capacity allocations and population-to-shelter flows."
        />
      ) : (
        <>
          {/* 2. Horizontal Capacity Metrics Strip */}
          <div
            className="tts-evac-metrics"
            role="region"
            aria-label="Shelter capacity metrics"
          >
            <div className="tts-evac-metrics__grid">
              <div className="tts-evac-metric">
                <span className="tts-evac-metric__val">
                  {metrics.totalCapacity.toLocaleString()}
                </span>
                <span className="tts-evac-metric__lbl">
                  Total Available Capacity
                </span>
              </div>

              <div className="tts-evac-metric">
                <span className="tts-evac-metric__val tts-evac-metric__val--green">
                  {metrics.totalAssigned.toLocaleString()}
                </span>
                <span className="tts-evac-metric__lbl">
                  Assigned Population (Planned)
                </span>
              </div>

              <div className="tts-evac-metric">
                <span className="tts-evac-metric__val">
                  {metrics.remainingCapacity.toLocaleString()}
                </span>
                <span className="tts-evac-metric__lbl">
                  Remaining Capacity (Planned)
                </span>
              </div>

              <div className="tts-evac-metric">
                <span
                  className={`tts-evac-metric__val ${
                    metrics.totalUnresolved > 0
                      ? "tts-evac-metric__val--orange"
                      : "tts-evac-metric__val--green"
                  }`}
                >
                  {metrics.totalUnresolved.toLocaleString()}
                </span>
                <span className="tts-evac-metric__lbl">
                  Unresolved Population
                </span>
              </div>

              <div className="tts-evac-metric">
                <span className="tts-evac-metric__val">
                  {metrics.shelterCount}
                </span>
                <span className="tts-evac-metric__lbl">Shelters</span>
              </div>
            </div>

            {onRecalculatePlan ? (
              <button
                type="button"
                className="tts-evac-recalc-btn"
                disabled={isRunningScenario}
                onClick={onRecalculatePlan}
              >
                <RefreshCw
                  size={14}
                  aria-hidden="true"
                  className={isRunningScenario ? "tts-spin" : ""}
                />
                {isRunningScenario ? "RECALCULATING..." : "RECALCULATE"}
              </button>
            ) : null}
          </div>

          {/* 3. Main Split Workspace: Stage + Collapsible Resource Inspector */}
          <div
            className={`tts-evac-workspace ${
              inspectorCollapsed ? "tts-evac-workspace--collapsed" : ""
            }`}
          >
            <div className="tts-evac-stage">
              {activeTab === "allocation" ? (
                <>
                  {/* Top Grid: Sankey Flow Diagram + Shelter Utilization */}
                  <div className="tts-shlt-main-grid">
                    {/* Interactive Sankey-Style Flow Diagram */}
                    <section
                      className="tts-shlt-panel"
                      aria-label="Population to shelter allocation flow"
                    >
                      <div className="tts-evac-panel-head">
                        <div>
                          <h3 className="tts-evac-panel-title">
                            POPULATION &rarr; SHELTER ALLOCATION (PLANNED)
                          </h3>
                          <span className="tts-evac-panel-sub">
                            Planned ENG-04 assignments (not live occupancy).
                            Flow width represents assigned residents.
                          </span>
                        </div>
                        <div className="tts-evac-legend">
                          <span className="tts-evac-legend__item">
                            <i className="tts-evac-swatch tts-evac-swatch--transit" />
                            Allocated
                          </span>
                          <span className="tts-evac-legend__item">
                            <i
                              className="tts-evac-swatch"
                              style={{ background: "var(--tts-signal-orange)" }}
                            />
                            Unresolved
                          </span>
                        </div>
                      </div>

                      <div className="tts-shlt-sankey-wrap">
                        <svg
                          viewBox={`0 0 ${sankeyLayout.svgWidth} ${sankeyLayout.svgHeight}`}
                          className="tts-shlt-sankey-svg"
                          role="img"
                          aria-label="Interactive population zone to shelter allocation Sankey diagram"
                        >
                          {/* Connecting Flow Ribbons */}
                          {sankeyLayout.links.map((link) => {
                            const isDimmed =
                              hoveredNodeId !== null &&
                              hoveredNodeId !== link.fromId &&
                              hoveredNodeId !== link.toId;
                            return (
                              <path
                                key={link.id}
                                d={link.path}
                                fill="none"
                                stroke={
                                  link.isUnresolved ? "#FF6038" : "#86C99B"
                                }
                                strokeWidth={link.strokeWidth}
                                strokeOpacity={isDimmed ? 0.14 : 0.48}
                                aria-label={`${link.fromId} to ${link.toId}: ${link.value.toLocaleString()} residents`}
                              />
                            );
                          })}

                          {/* Left Column: Population Zones */}
                          {sankeyLayout.leftPositions.map((node) => {
                            const hasUnresolved = node.unresolvedPopulation > 0;
                            return (
                              <g
                                key={node.zoneId}
                                onMouseEnter={() =>
                                  setHoveredNodeId(node.zoneId)
                                }
                                onMouseLeave={() => setHoveredNodeId(null)}
                                style={{ cursor: "pointer" }}
                              >
                                <rect
                                  x={node.x}
                                  y={node.y}
                                  width={node.w}
                                  height={node.h}
                                  rx={2}
                                  fill="#181A17"
                                  stroke={
                                    hasUnresolved ? "#FF6038" : "#86C99B"
                                  }
                                  strokeWidth={
                                    hoveredNodeId === node.zoneId ? 2 : 1.2
                                  }
                                />
                                <text
                                  x={node.x + 10}
                                  y={node.y + 21}
                                  fill="#F2F1EB"
                                  fontSize="11.5"
                                  fontFamily="var(--tts-font-mono)"
                                  fontWeight="600"
                                >
                                  {node.zoneId}
                                </text>
                                <text
                                  x={node.x + 10}
                                  y={node.y + 38}
                                  fill="#93968E"
                                  fontSize="10.5"
                                  fontFamily="var(--tts-font-mono)"
                                >
                                  {node.totalPopulation.toLocaleString()} pop
                                  {hasUnresolved
                                    ? ` · ${node.unresolvedPopulation.toLocaleString()} unres.`
                                    : ""}
                                </text>
                              </g>
                            );
                          })}

                          {/* Right Column: Shelters + Unresolved Target */}
                          {sankeyLayout.rightPositions.map((node) => {
                            const isSelected = effectiveShelterId === node.id;
                            return (
                              <g
                                key={node.id}
                                onMouseEnter={() => setHoveredNodeId(node.id)}
                                onMouseLeave={() => setHoveredNodeId(null)}
                                onClick={() => {
                                  if (!node.isUnresolved) {
                                    setSelectedShelterId(node.id);
                                    setInspectorCollapsed(false);
                                  }
                                }}
                                style={{
                                  cursor: node.isUnresolved
                                    ? "default"
                                    : "pointer",
                                }}
                              >
                                <rect
                                  x={node.x}
                                  y={node.y}
                                  width={node.w}
                                  height={node.h}
                                  rx={2}
                                  fill={
                                    node.isUnresolved
                                      ? "rgba(255, 96, 56, 0.1)"
                                      : isSelected
                                        ? "rgba(255, 96, 56, 0.08)"
                                        : "#181A17"
                                  }
                                  stroke={
                                    node.isUnresolved
                                      ? "#FF6038"
                                      : isSelected
                                        ? "#FF6038"
                                        : "rgba(134, 201, 155, 0.65)"
                                  }
                                  strokeDasharray={
                                    node.isUnresolved ? "4 3" : undefined
                                  }
                                  strokeWidth={isSelected ? 2 : 1.2}
                                />
                                <text
                                  x={node.x + 10}
                                  y={node.y + 21}
                                  fill={
                                    node.isUnresolved ? "#FF6038" : "#F2F1EB"
                                  }
                                  fontSize="11"
                                  fontFamily="var(--tts-font-mono)"
                                  fontWeight="600"
                                >
                                  {node.label.length > 23
                                    ? `${node.label.slice(0, 22)}…`
                                    : node.label}
                                </text>
                                <text
                                  x={node.x + 10}
                                  y={node.y + 38}
                                  fill="#93968E"
                                  fontSize="10.5"
                                  fontFamily="var(--tts-font-mono)"
                                >
                                  {node.sublabel}
                                </text>
                              </g>
                            );
                          })}
                        </svg>
                      </div>
                    </section>

                    {/* Shelter Utilization Panel */}
                    <section
                      className="tts-shlt-panel"
                      aria-label="Shelter utilization indicators"
                    >
                      <div className="tts-evac-panel-head">
                        <div>
                          <h3 className="tts-evac-panel-title">
                            SHELTER UTILIZATION
                          </h3>
                          <span className="tts-evac-panel-sub">
                            Select a shelter to inspect readiness and corridors.
                          </span>
                        </div>
                      </div>

                      <div className="tts-shlt-util-list">
                        {shelters.map((shelter) => {
                          const isSelected =
                            effectiveShelterId === shelter.shelterId;
                          return (
                            <button
                              key={shelter.shelterId}
                              type="button"
                              className={`tts-shlt-util-card ${
                                isSelected ? "tts-shlt-util-card--selected" : ""
                              }`}
                              onClick={() => {
                                setSelectedShelterId(shelter.shelterId);
                                setInspectorCollapsed(false);
                              }}
                            >
                              <div className="tts-shlt-util-card__top">
                                <div>
                                  <div className="tts-shlt-util-card__name">
                                    {shelter.name}
                                  </div>
                                  <div className="mono tts-shlt-util-card__id">
                                    {shelter.shelterId}
                                  </div>
                                </div>
                                <span
                                  className="mono tts-shlt-util-card__pct"
                                  style={{
                                    color: shelter.isAtCapacity
                                      ? "var(--tts-signal-orange)"
                                      : "var(--tts-safe-green)",
                                  }}
                                >
                                  {shelter.utilizationPct}%
                                </span>
                              </div>

                              <div className="tts-shlt-bar">
                                <div
                                  className={`tts-shlt-bar__fill ${
                                    shelter.isAtCapacity ||
                                    shelter.isHighUtilization
                                      ? "tts-shlt-bar__fill--full"
                                      : ""
                                  }`}
                                  style={{ width: `${shelter.utilizationPct}%` }}
                                />
                              </div>

                              <div className="tts-shlt-util-card__foot mono">
                                <span>
                                  {shelter.assignedPopulation} /{" "}
                                  {shelter.availableCapacity}
                                </span>
                                <span>
                                  {shelter.isAtCapacity
                                    ? "AT CAPACITY (0 rem.)"
                                    : `${shelter.remainingCapacity.toLocaleString()} rem.`}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  </div>

                  {/* Bottom Row: Resource Readiness + Livestock Planning */}
                  <div className="tts-shlt-bottom-grid">
                    <section
                      className="tts-shlt-panel"
                      aria-label="Resource readiness overview"
                    >
                      <div className="tts-evac-panel-head">
                        <h3 className="tts-evac-panel-title">
                          RESOURCE READINESS (REPORTED ONLY)
                        </h3>
                      </div>
                      <div className="tts-shlt-res-strip">
                        <div className="tts-shlt-res-tile">
                          <HeartPulse size={16} aria-hidden="true" />
                          <div>
                            <div className="tts-shlt-res-tile__lbl">
                              Medical Support
                            </div>
                            <div className="mono tts-shlt-res-tile__val">
                              {metrics.medicalKnownCount > 0
                                ? `${metrics.medicalCount} / ${metrics.medicalKnownCount} SHELTERS`
                                : "NOT METERED"}
                            </div>
                          </div>
                        </div>

                        <div className="tts-shlt-res-tile">
                          <Zap size={16} aria-hidden="true" />
                          <div>
                            <div className="tts-shlt-res-tile__lbl">
                              Backup Power
                            </div>
                            <div className="mono tts-shlt-res-tile__val">
                              {metrics.powerKnownCount > 0
                                ? `${metrics.powerCount} / ${metrics.powerKnownCount} SHELTERS`
                                : "NOT METERED"}
                            </div>
                          </div>
                        </div>

                        <div className="tts-shlt-res-tile">
                          <Package size={16} aria-hidden="true" />
                          <div>
                            <div className="tts-shlt-res-tile__lbl">
                              Food / Water / Supplies
                            </div>
                            <div
                              className="mono tts-shlt-res-tile__val"
                              style={{ color: "var(--tts-muted-grey)" }}
                            >
                              UNAVAILABLE IN API
                            </div>
                          </div>
                        </div>
                      </div>
                    </section>

                    <section
                      className="tts-shlt-panel"
                      aria-label="Livestock evacuation management"
                    >
                      <div className="tts-evac-panel-head">
                        <h3 className="tts-evac-panel-title">
                          <PawPrint
                            size={15}
                            aria-hidden="true"
                            style={{ verticalAlign: "-2px", marginRight: "0.4rem" }}
                          />
                          LIVESTOCK PLANNING (DIV-03)
                        </h3>
                        <span className="tts-badge tts-badge--warning mono">
                          {livestock
                            ? "SYNTHETIC PLAN"
                            : isMockMode ? "SYNTHETIC FIXTURE" : "UNAVAILABLE"}
                        </span>
                      </div>
                      {livestock ? (
                        <p className="tts-shlt-livestock-note">{livestockSummary}</p>
                      ) : !isMockMode || !dataset ? (
                        <p className="tts-shlt-livestock-note">
                          Livestock group telemetry unavailable for this scenario.
                        </p>
                      ) : (
                        <p className="tts-shlt-livestock-note">
                          {dataset.livestock_groups.length} synthetic livestock
                          groups loaded in fixture mode. Open the{" "}
                          <strong>Livestock</strong> tab to inspect group
                          details.
                        </p>
                      )}
                    </section>
                  </div>
                </>
              ) : activeTab === "status" ? (
                /* Shelter Status Detailed Table */
                <section
                  className="tts-evac-subview"
                  aria-label="Shelter capacity directory"
                >
                  <div className="tts-evac-panel-head">
                    <div>
                      <h3 className="tts-evac-panel-title">
                        SHELTER CAPACITY DIRECTORY (ENG-04)
                      </h3>
                      <span className="tts-evac-panel-sub">
                        Available capacity before allocation vs planned
                        assignments. Fully utilized shelters remain within
                        certified capacity limits.
                      </span>
                    </div>
                  </div>
                  <div className="tts-table-wrap">
                    <table className="tts-table">
                      <thead>
                        <tr>
                          <th>Shelter</th>
                          <th>Available Before Alloc.</th>
                          <th>Assigned (Planned)</th>
                          <th>Remaining</th>
                          <th>Utilization</th>
                          <th>Assigned Zones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shelters.map((s) => (
                          <tr
                            key={s.shelterId}
                            className={
                              effectiveShelterId === s.shelterId
                                ? "tts-evac-row-selected"
                                : ""
                            }
                            style={{ cursor: "pointer" }}
                            onClick={() => {
                              setSelectedShelterId(s.shelterId);
                              setInspectorCollapsed(false);
                            }}
                          >
                            <td>
                              <strong className="mono">{s.shelterId}</strong>
                              <div
                                style={{
                                  fontSize: "0.74rem",
                                  color: "var(--tts-muted-grey)",
                                }}
                              >
                                {s.name}
                              </div>
                            </td>
                            <td className="mono">
                              {s.availableCapacity.toLocaleString()}
                            </td>
                            <td className="mono">
                              {s.assignedPopulation.toLocaleString()}
                            </td>
                            <td className="mono">
                              {s.remainingCapacity.toLocaleString()}
                            </td>
                            <td className="mono">
                              {s.utilizationPct}%
                              {s.isAtCapacity ? " (AT CAPACITY)" : ""}
                            </td>
                            <td className="mono">
                              {s.assignedZoneIds.join(", ") || "None"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : activeTab === "resources" ? (
                /* Resources Tab (strictly truthful, zero invented stocks) */
                <section
                  className="tts-evac-subview"
                  aria-label="Shelter resources and readiness"
                >
                  <div className="tts-evac-panel-head">
                    <div>
                      <h3 className="tts-evac-panel-title">
                        SHELTER INFRASTRUCTURE &amp; RESOURCE TELEMETRY
                      </h3>
                      <span className="tts-evac-panel-sub">
                        Displays only verified facility flags from scenario
                        metadata. Consumable stocks (food, water, medical
                        supplies) are not metered by the current backend.
                      </span>
                    </div>
                  </div>
                  <div className="tts-table-wrap">
                    <table className="tts-table">
                      <thead>
                        <tr>
                          <th>Shelter</th>
                          <th>Medical Support</th>
                          <th>Backup Power</th>
                          <th>Food / Water / Supplies</th>
                          <th>Associated Corridors</th>
                        </tr>
                      </thead>
                      <tbody>
                        {shelters.map((s) => (
                          <tr key={s.shelterId}>
                            <td className="mono">
                              <strong>{s.shelterId}</strong> ({s.name})
                            </td>
                            <td className="mono">
                              {s.hasMedicalSupport === null
                                ? "Unknown (Not in API)"
                                : s.hasMedicalSupport
                                  ? "Yes"
                                  : "No"}
                            </td>
                            <td className="mono">
                              {s.hasBackupPower === null
                                ? "Unknown (Not in API)"
                                : s.hasBackupPower
                                  ? "Yes"
                                  : "No"}
                            </td>
                            <td
                              className="mono"
                              style={{ color: "var(--tts-muted-grey)" }}
                            >
                              UNAVAILABLE — NOT IN API
                            </td>
                            <td className="mono">{s.routes.length} routes</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              ) : (
                /* Livestock Tab */
                <section
                  className="tts-evac-subview"
                  aria-label="Livestock evacuation management"
                >
                  <div className="tts-evac-panel-head">
                    <div>
                      <h3 className="tts-evac-panel-title">
                        LIVESTOCK EVACUATION &amp; RESOURCE CONFLICTS (DIV-03)
                      </h3>
                    </div>
                    <span className="tts-badge tts-badge--warning mono">
                      {livestock
                        ? "SYNTHETIC PLAN"
                        : isMockMode ? "SYNTHETIC FIXTURE" : "UNAVAILABLE"}
                    </span>
                  </div>

                  {livestock ? (
                    <>
                      <p className="tts-shlt-livestock-note">{livestockSummary}</p>
                      <LivestockResults plan={livestock} />
                    </>
                  ) : !isMockMode || !dataset ? (
                    <EmptyState
                      title="Livestock planning unavailable for this scenario"
                      description="This scenario has no configured livestock groups, compatible corridors or dedicated holding resources."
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
                            <th>Conflict</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dataset.livestock_groups.map((group) => (
                            <tr key={group.group_id}>
                              <td className="mono">
                                {group.group_id}
                                <div style={{ fontSize: "0.72rem" }}>
                                  {group.zone_id}
                                </div>
                              </td>
                              <td className="mono">
                                {group.animal_type} ({group.quantity})
                              </td>
                              <td className="mono">
                                {group.assigned_shelter_id ?? "UNRESOLVED"}
                              </td>
                              <td>{group.transport_required}</td>
                              <td className="mono">
                                Fodder: {group.fodder_status} · Water:{" "}
                                {group.water_status}
                              </td>
                              <td>
                                {group.conflict_note ? (
                                  <span className="tts-badge tts-badge--critical">
                                    <AlertTriangle
                                      size={12}
                                      aria-hidden="true"
                                    />{" "}
                                    {group.conflict_note}
                                  </span>
                                ) : (
                                  "None"
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </div>

            {/* 4. Collapsible Right-Side Resource Inspector */}
            {inspectorCollapsed ? (
              <aside
                className="tts-chief-inspector tts-chief-inspector--collapsed"
                aria-label="Resource inspector (collapsed)"
              >
                <button
                  type="button"
                  className="tts-opmap-icon-btn"
                  aria-label="Expand resource inspector"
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
                aria-label="Resource inspector"
              >
                <div className="tts-chief-inspector__head">
                  <span className="tts-chief-inspector__title">
                    RESOURCE INSPECTOR
                  </span>
                  <button
                    type="button"
                    className="tts-opmap-icon-btn"
                    aria-label="Collapse resource inspector"
                    onClick={() => setInspectorCollapsed(true)}
                  >
                    <PanelRightClose size={15} aria-hidden="true" />
                  </button>
                </div>

                {selectedShelter ? (
                  <div className="tts-chief-insp__body">
                    <div className="tts-chief-insp__hero">
                      <div className="tts-chief-insp__hero-left">
                        <span
                          className={`tts-chief-insp__icon ${
                            selectedShelter.isAtCapacity
                              ? ""
                              : "tts-chief-insp__icon--shield"
                          }`}
                        >
                          <Building2 size={17} aria-hidden="true" />
                        </span>
                        <div>
                          <div className="tts-chief-insp__name">
                            {selectedShelter.name}
                          </div>
                          <div className="tts-chief-insp__sub mono">
                            {selectedShelter.shelterId}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`tts-chief-pill ${
                          selectedShelter.isAtCapacity
                            ? "tts-chief-pill--red"
                            : "tts-chief-pill--green"
                        }`}
                      >
                        {selectedShelter.isAtCapacity
                          ? "AT CAPACITY"
                          : selectedShelter.isHighUtilization
                            ? "HIGH UTILIZATION"
                            : "AVAILABLE"}
                      </span>
                    </div>

                    <div className="tts-chief-kv-list">
                      <div className="tts-chief-kv">
                        <span>Available Capacity</span>
                        <strong className="mono">
                          {selectedShelter.availableCapacity.toLocaleString()}
                        </strong>
                      </div>
                      <div className="tts-chief-kv">
                        <span>Assigned Population (Planned)</span>
                        <strong className="mono">
                          {selectedShelter.assignedPopulation.toLocaleString()}
                        </strong>
                      </div>
                      <div className="tts-chief-kv">
                        <span>Remaining Capacity</span>
                        <strong className="mono">
                          {selectedShelter.remainingCapacity.toLocaleString()}
                        </strong>
                      </div>
                      <div className="tts-chief-kv">
                        <span>Utilization</span>
                        <strong
                          className="mono"
                          style={{
                            color: selectedShelter.isAtCapacity
                              ? "var(--tts-signal-orange)"
                              : "var(--tts-safe-green)",
                          }}
                        >
                          {selectedShelter.utilizationPct}%
                        </strong>
                      </div>
                      <div className="tts-chief-kv tts-chief-kv--stack">
                        <span>Assigned Population Zones</span>
                        <div className="tts-chief-tool-chips">
                          {selectedShelter.assignedZoneIds.length > 0 ? (
                            selectedShelter.assignedZoneIds.map((zId) => (
                              <span
                                key={zId}
                                className="tts-chief-tool-chip mono"
                              >
                                {zId}
                              </span>
                            ))
                          ) : (
                            <span
                              className="mono"
                              style={{ color: "var(--tts-muted-grey)" }}
                            >
                              None assigned
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="tts-chief-kv">
                        <span>Medical Support</span>
                        <strong className="mono">
                          {selectedShelter.hasMedicalSupport === null
                            ? "Unknown (Not in API)"
                            : selectedShelter.hasMedicalSupport
                              ? "Yes"
                              : "No"}
                        </strong>
                      </div>
                      <div className="tts-chief-kv">
                        <span>Backup Power</span>
                        <strong className="mono">
                          {selectedShelter.hasBackupPower === null
                            ? "Unknown (Not in API)"
                            : selectedShelter.hasBackupPower
                              ? "Yes"
                              : "No"}
                        </strong>
                      </div>
                      <div className="tts-chief-kv">
                        <span>Associated Corridors</span>
                        <strong className="mono">
                          {selectedShelter.routes.length}
                        </strong>
                      </div>
                    </div>

                    {/* Expandable Technical Sections */}
                    <div className="tts-chief-accordions">
                      <details className="tts-chief-acc">
                        <summary>
                          <GitBranch size={14} aria-hidden="true" />
                          Allocation Breakdown (
                          {selectedShelter.allocations.length})
                        </summary>
                        <div className="tts-chief-acc__body mono">
                          {selectedShelter.allocations.length === 0 ? (
                            <div>No planned allocations to this shelter.</div>
                          ) : (
                            selectedShelter.allocations.map((a) => (
                              <div key={`${a.zone_id}-${a.shelter_id}`}>
                                {a.zone_id}:{" "}
                                {a.assigned_population.toLocaleString()} assigned
                                {a.unassigned_overflow > 0
                                  ? ` · Overflow ${a.unassigned_overflow.toLocaleString()}`
                                  : ""}
                              </div>
                            ))
                          )}
                        </div>
                      </details>

                      <details className="tts-chief-acc">
                        <summary>
                          <Route size={14} aria-hidden="true" />
                          Associated Evacuation Corridors (
                          {selectedShelter.routes.length})
                        </summary>
                        <div className="tts-chief-acc__body mono">
                          {selectedShelter.routes.length === 0 ? (
                            <div>No corridors linked to this shelter.</div>
                          ) : (
                            selectedShelter.routes.map((r) => (
                              <div key={r.route_id}>
                                <strong>{r.route_id}</strong> ({r.zone_id}) [
                                {r.is_available ? "OPEN" : "BLOCKED"}] ·{" "}
                                {r.estimated_transit_minutes} min
                              </div>
                            ))
                          )}
                        </div>
                      </details>

                      <details className="tts-chief-acc">
                        <summary>
                          <Database size={14} aria-hidden="true" />
                          Calculation Receipts (ENG-04)
                        </summary>
                        <div className="tts-chief-acc__body mono">
                          {selectedShelter.calculationRefs.length === 0 ? (
                            <div>No ENG-04 receipt recorded.</div>
                          ) : (
                            selectedShelter.calculationRefs.map((ref) => (
                              <div key={ref}>{ref}</div>
                            ))
                          )}
                        </div>
                      </details>
                    </div>
                  </div>
                ) : (
                  <div className="tts-chief-insp__body">
                    <p className="tts-chief-insp__note">
                      Select a shelter from the flow diagram or utilization list
                      to inspect capacity, medical support, backup power, and
                      corridors.
                    </p>
                  </div>
                )}
              </aside>
            )}
          </div>
        </>
      )}
    </section>
  );
}
