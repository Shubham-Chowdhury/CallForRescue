import type {
  RouteAssessment,
  ShelterAllocation,
  ZoneTimeToSafetyResult,
} from "../types/contracts";

export interface ZoneTimingSemantics {
  isInfeasible: boolean;
  hasViableRoute: boolean;
  preparationMinutes: number;
  transitLabel: string;
  marginDisplayLabel: string;
  marginDetailText: string;
  infeasibilityReason: string | null;
}

/**
 * Classifies deterministic ENG-03 / ENG-02 / ENG-04 zone timing without
 * conflating unavailable transit (`0.0m`) or preparation-only time differences
 * with feasible evacuation margins (`C1`).
 */
export function evaluateZoneTimingSemantics(
  zone: ZoneTimeToSafetyResult,
  routes: RouteAssessment[] = [],
  allocations: ShelterAllocation[] = []
): ZoneTimingSemantics {
  const preparationMinutes = Number(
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

  const isInfeasible =
    zone.evacuation_feasible === false ||
    !hasViableRoute ||
    zone.evacuation_status === "SHELTER_IN_PLACE_REQUIRED" ||
    zone.safety_margin_minutes === null ||
    zone.safety_margin_minutes < 0;

  let infeasibilityReason: string | null = null;
  if (isInfeasible) {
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

    if (!hasViableRoute) {
      if (blockedSegs.length > 0) {
        infeasibilityReason = `No viable evacuation route before road closure or hazard onset (blocked/closed: ${blockedSegs.join(", ")}). Shelter-in-place required.`;
      } else if (zoneRoutes.length > 0 && zoneRoutes.every((r) => !r.is_available)) {
        infeasibilityReason =
          "All candidate evacuation corridors close or flood before transit can complete. Shelter-in-place required.";
      } else if (overflow > 0 && assigned === 0) {
        infeasibilityReason = `No reachable shelter capacity available (${overflow.toLocaleString()} residents unassigned).`;
      } else {
        infeasibilityReason =
          "No verified available route is assigned for this zone; route transit cannot complete safely.";
      }
    } else if (zone.safety_margin_minutes !== null && zone.safety_margin_minutes < 0) {
      const ttsText =
        zone.time_to_safety_minutes !== null
          ? `${zone.time_to_safety_minutes.toFixed(1)}m`
          : "N/A";
      infeasibilityReason = `Negative evacuation margin (${zone.safety_margin_minutes.toFixed(1)} min): full evacuation duration (${ttsText}) exceeds hazard lead time (${zone.time_to_impact_minutes.toFixed(1)}m).`;
    }
  }

  const transitLabel =
    hasViableRoute && zone.transit_minutes !== null
      ? `${zone.transit_minutes.toFixed(1)} min`
      : "Unavailable (no viable route)";

  const signedMargin =
    zone.safety_margin_minutes !== null
      ? `${zone.safety_margin_minutes >= 0 ? "+" : ""}${zone.safety_margin_minutes.toFixed(1)} min`
      : "Unavailable";

  const marginDisplayLabel =
    !hasViableRoute || zone.safety_margin_minutes === null
      ? "INFEASIBLE (Transit N/A)"
      : signedMargin;

  const marginDetailText =
    !hasViableRoute ||
    zone.time_to_safety_minutes === null ||
    zone.transit_minutes === null
      ? `Prep baseline ${preparationMinutes.toFixed(1)}m (mob ${zone.mobilization_minutes.toFixed(1)} + clr ${zone.clearance_minutes.toFixed(1)} + buf ${zone.safety_buffer_minutes.toFixed(1)}); route transit, T_safety, and evacuation margin unavailable.`
      : `T_safety ${zone.time_to_safety_minutes.toFixed(1)}m = prep ${preparationMinutes.toFixed(1)}m (mob ${zone.mobilization_minutes.toFixed(1)} + clr ${zone.clearance_minutes.toFixed(1)} + buf ${zone.safety_buffer_minutes.toFixed(1)}) + transit ${zone.transit_minutes.toFixed(1)}m vs T_impact ${zone.time_to_impact_minutes.toFixed(1)}m.`;

  return {
    isInfeasible,
    hasViableRoute,
    preparationMinutes,
    transitLabel,
    marginDisplayLabel,
    marginDetailText,
    infeasibilityReason,
  };
}
