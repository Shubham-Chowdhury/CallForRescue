"""ENG-03: Deterministic Time-to-Safety (T_safety) & Margin Engine."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    HazardImpactResult,
    PopulationZone,
    RouteAssessment,
    ZoneEvacuationStatus,
    ZoneTimeToSafetyResult,
)

from .interfaces import TimeToSafetyEngineProtocol

ENGINE_VERSION = "3.0.0"


class DeterministicTTSEngine(TimeToSafetyEngineProtocol):
    """Deterministic implementation of ENG-03.

    Calculates mobilization, clearance, transit, and buffer times, and computes
    exact safety margin = time_to_impact - time_to_safety with canonical status classifications.
    """

    def compute_tts_margins(
        self,
        zones: list[PopulationZone],
        hazard_impacts: list[HazardImpactResult],
        routes: list[RouteAssessment],
        safety_buffer_minutes: float = 10.0,
    ) -> tuple[list[ZoneTimeToSafetyResult], EngineCalculationReceipt]:
        impact_map = {h.zone_id: h for h in hazard_impacts}
        routes_by_zone: dict[str, list[RouteAssessment]] = {}
        for r in routes:
            routes_by_zone.setdefault(r.zone_id, []).append(r)

        buffer_min = max(0.0, float(safety_buffer_minutes))

        # Deterministic digest of inputs
        canonical_input = {
            "buffer": buffer_min,
            "zones": sorted([z.zone_id for z in zones]),
            "impacts": sorted(
                [
                    {
                        "zone_id": h.zone_id,
                        "time_to_impact": h.time_to_impact_minutes,
                        "severity": h.hazard_severity_index,
                    }
                    for h in hazard_impacts
                ],
                key=lambda x: x["zone_id"],
            ),
            "routes": sorted(
                [
                    {
                        "route_id": r.route_id,
                        "zone_id": r.zone_id,
                        "is_available": r.is_available,
                        "transit": r.estimated_transit_minutes,
                    }
                    for r in routes
                ],
                key=lambda x: x["route_id"],
            ),
        }
        digest = hashlib.sha256(
            json.dumps(canonical_input, sort_keys=True).encode("utf-8")
        ).hexdigest()
        now = datetime.now(timezone.utc)
        engine_run_id = f"eng-03-run-{digest[:12]}"

        tts_results: list[ZoneTimeToSafetyResult] = []

        for zone in zones:
            impact = impact_map.get(zone.zone_id)
            time_to_impact = impact.time_to_impact_minutes if impact else 0.0

            # Find best available route for this zone
            zone_routes = routes_by_zone.get(zone.zone_id, [])
            available_routes = [r for r in zone_routes if r.is_available]

            mobilization = round(zone.baseline_mobilization_minutes, 1)
            clearance = round(zone.baseline_clearance_minutes, 1)

            if available_routes:
                # Select route with minimal transit minutes
                best_route = min(available_routes, key=lambda r: r.estimated_transit_minutes)
                transit = round(best_route.estimated_transit_minutes, 1)
                rec_route_id: str | None = best_route.route_id
                has_viable_route = True
            else:
                # No open path exists
                best_route = zone_routes[0] if zone_routes else None
                transit = round(best_route.estimated_transit_minutes, 1) if best_route else 0.0
                rec_route_id = None
                has_viable_route = False

            tts = round(mobilization + clearance + transit + buffer_min, 4)
            margin = round(time_to_impact - tts, 4)

            # Contractual classification (DATA_CONTRACTS.md)
            if not has_viable_route or margin < -15.0:
                evac_status = ZoneEvacuationStatus.SHELTER_IN_PLACE_REQUIRED
            elif -15.0 <= margin < 0.0:
                evac_status = ZoneEvacuationStatus.CRITICAL_DEFICIT
            elif 0.0 <= margin < 15.0:
                evac_status = ZoneEvacuationStatus.TIGHT_MARGIN
            else:
                evac_status = ZoneEvacuationStatus.SAFE_MARGIN

            tts_results.append(
                ZoneTimeToSafetyResult(
                    zone_id=zone.zone_id,
                    mobilization_minutes=mobilization,
                    clearance_minutes=clearance,
                    transit_minutes=transit,
                    safety_buffer_minutes=buffer_min,
                    time_to_safety_minutes=tts,
                    time_to_impact_minutes=time_to_impact,
                    safety_margin_minutes=margin,
                    evacuation_status=evac_status,
                    recommended_route_id=rec_route_id,
                    calculation_ref=engine_run_id,
                )
            )

        receipt = EngineCalculationReceipt(
            engine_run_id=engine_run_id,
            engine_id=EngineId.TTS_ENGINE,
            engine_version=ENGINE_VERSION,
            input_digest=digest,
            computed_at=now,
            deterministic=True,
        )

        return tts_results, receipt
