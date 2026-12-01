import type {
  DivisionAssessment,
  RouteAssessment,
  ShelterAllocation,
  ZoneTimeToSafetyResult,
} from "../types/contracts";

export interface ZoneTimingSemantics {
  isInfeasible: boolean;
  hasViableRoute: boolean;
  isTimingAvailable: boolean;
  preparationMinutes: number;
  transitLabel: string;
  totalTtsLabel: string;
  marginDisplayLabel: string;
  infeasibilityReason: string | null;
}

/**
 * Safely formats nullable numeric durations without calling `.toFixed()` on `null`.
 */
export function formatNullableMinutes(
  value: number | null | undefined,
  options: { digits?: number; signed?: boolean; fallback?: string } = {}
): string {
  const { digits = 1, signed = false, fallback = "Unavailable" } = options;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const prefix = signed && value >= 0 ? "+" : "";
  return `${prefix}${value.toFixed(digits)} min`;
}

/**
 * Consumes canonical `ZoneTimeToSafetyResult` (`C10`) along with evidence from
 * `ENG-02` routes, `ENG-04` allocations, and `DIV-02` warnings without ever
 * substituting `null` transit with `0` or independently recomputing margins.
 */
export function evaluateZoneTimingSemantics(
  zone: ZoneTimeToSafetyResult,
  routes: RouteAssessment[] = [],
  allocations: ShelterAllocation[] = [],
  divisionAssessments: DivisionAssessment[] = []
): ZoneTimingSemantics {
  const preparationMinutes =
    typeof zone.preparation_estimate_minutes === "number" &&
    Number.isFinite(zone.preparation_estimate_minutes)
      ? Number(zone.preparation_estimate_minutes.toFixed(1))
      : Number(
          (
            zone.mobilization_minutes +
            zone.clearance_minutes +
            zone.safety_buffer_minutes
          ).toFixed(1)
        );

  const recommendedRoute =
    zone.recommended_route_id !== null
      ? routes.find(
          (r) => r.route_id === zone.recommended_route_id && r.zone_id === zone.zone_id
        ) ?? null
      : null;

  const hasViableRoute =
    zone.recommended_route_id !== null &&
    zone.evacuation_status !== "SHELTER_IN_PLACE_REQUIRED" &&
    (recommendedRoute === null ||
      (recommendedRoute.is_available && recommendedRoute.blocked_segments.length === 0));

  const isTimingAvailable =
    hasViableRoute &&
    zone.evacuation_feasible !== false &&
    zone.transit_minutes !== null &&
    zone.time_to_safety_minutes !== null &&
    zone.safety_margin_minutes !== null;

  const isInfeasible =
    zone.evacuation_feasible === false ||
    !isTimingAvailable ||
    !hasViableRoute ||
    zone.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
    (zone.safety_margin_minutes !== null && zone.safety_margin_minutes < 0);

  let infeasibilityReason: string | null = null;
  if (isInfeasible) {
    const evidenceParts: string[] = [];
    const zoneRoutes = routes.filter((r) => r.zone_id === zone.zone_id);
    const blockedSegs = Array.from(
      new Set(zoneRoutes.flatMap((r) => r.blocked_segments))
    );
    const zoneAllocations = allocations.filter((a) => a.zone_id === zone.zone_id);
    const overflow = zoneAllocations.reduce(
      (sum, a) => sum + a.unassigned_overflow,
      0
    );
    const assigned = zoneAllocations.reduce(
      (sum, a) => sum + a.assigned_population,
      0
    );

    const div2Warnings = divisionAssessments
      .filter((d) => d.division_id === "DIV-02")
      .flatMap((d) => d.warnings)
      .filter((w) => w.includes(zone.zone_id));

    if (blockedSegs.length > 0) {
      evidenceParts.push(`Blocked/closed segments: ${blockedSegs.join(", ")}`);
    }
    if (overflow > 0 && assigned === 0) {
      evidenceParts.push(
        `No reachable shelter capacity (${overflow.toLocaleString()} residents unassigned)`
      );
    } else if (overflow > 0) {
      evidenceParts.push(
        `Partial shelter capacity deficit (${overflow.toLocaleString()} unassigned)`
      );
    }
    if (zoneRoutes.length > 0 && zoneRoutes.every((r) => !r.is_available)) {
      evidenceParts.push("All candidate routes are closed or miss closure/hazard deadlines");
    }
    if (
      zone.safety_margin_minutes !== null &&
      zone.safety_margin_minutes < 0
    ) {
      evidenceParts.push(
        `Negative safety margin (${zone.safety_margin_minutes.toFixed(1)} min)`
      );
    }
    if (div2Warnings.length > 0 && evidenceParts.length === 0) {
      evidenceParts.push(div2Warnings.join("; "));
    }

    infeasibilityReason =
      evidenceParts.length > 0
        ? `${evidenceParts.join(". ")}. Shelter-in-place guidance applies.`
        : "Evacuation timing or feasible corridor is unavailable; transit and margin omitted.";
  }

  const transitLabel =
    hasViableRoute && zone.transit_minutes !== null
      ? `${zone.transit_minutes.toFixed(1)} min`
      : "Unavailable (no feasible route)";

  const totalTtsLabel =
    isTimingAvailable && zone.time_to_safety_minutes !== null
      ? `${zone.time_to_safety_minutes.toFixed(1)} min`
      : `Unavailable (prep estimate ${preparationMinutes.toFixed(1)} min only)`;

  const marginDisplayLabel =
    isTimingAvailable && zone.safety_margin_minutes !== null
      ? `${zone.safety_margin_minutes >= 0 ? "+" : ""}${zone.safety_margin_minutes.toFixed(1)} min`
      : "Unavailable (Infeasible)";

  return {
    isInfeasible,
    hasViableRoute,
    isTimingAvailable,
    preparationMinutes,
    transitLabel,
    totalTtsLabel,
    marginDisplayLabel,
    infeasibilityReason,
  };
}
