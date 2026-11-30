"""ENG-01: Deterministic Hazard Impact & Lead-Time Engine."""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timezone

from tts_contracts import (
    EngineCalculationReceipt,
    EngineId,
    HazardFeedSnapshot,
    HazardImpactResult,
    PopulationZone,
)

from .interfaces import HazardEngineProtocol

ENGINE_VERSION = "3.0.0"


class DeterministicHazardEngine(HazardEngineProtocol):
    """Deterministic implementation of ENG-01.

    Computes deterministic zone impact lead times and severity scores from
    pluggable prediction provider snapshots. Never hallucinates metrics.
    """

    def evaluate_impacts(
        self,
        zones: list[PopulationZone],
        snapshot: HazardFeedSnapshot,
        severity_multiplier: float = 1.0,
    ) -> tuple[list[HazardImpactResult], EngineCalculationReceipt]:
        multiplier = max(0.1, min(3.0, float(severity_multiplier)))
        signal_map = {sig.zone_id: sig for sig in snapshot.zone_signals}

        # Deterministic digest of canonical inputs
        canonical_input_repr = {
            "scenario_id": snapshot.scenario_id,
            "multiplier": multiplier,
            "zones": sorted([z.zone_id for z in zones]),
            "signals": sorted(
                [
                    {
                        "zone_id": s.zone_id,
                        "arrival": s.projected_arrival_minutes,
                        "intensity": s.raw_intensity_score,
                    }
                    for s in snapshot.zone_signals
                ],
                key=lambda x: x["zone_id"],
            ),
        }
        digest_bytes = hashlib.sha256(
            json.dumps(canonical_input_repr, sort_keys=True).encode("utf-8")
        ).hexdigest()

        now = datetime.now(timezone.utc)
        engine_run_id = f"eng-01-run-{digest_bytes[:12]}"

        results: list[HazardImpactResult] = []

        for zone in zones:
            sig = signal_map.get(zone.zone_id)
            if sig is not None:
                # Arrival time scales inversely with severity multiplier
                adj_arrival = max(0.0, round(sig.projected_arrival_minutes / multiplier, 1))
                adj_severity = min(1.0, max(0.0, round(sig.raw_intensity_score * multiplier, 4)))
                # Deterministic categorical classification
                if adj_severity >= 0.90:
                    impact_level = "CRITICAL"
                elif adj_severity >= 0.75:
                    impact_level = "SEVERE"
                elif adj_severity >= 0.50:
                    impact_level = "HIGH"
                elif adj_severity >= 0.25:
                    impact_level = "MODERATE"
                else:
                    impact_level = "LOW"
            else:
                # Conservative fail-closed for unmonitored zone: immediate threat and explicit unknown status
                adj_arrival = 0.0
                adj_severity = 1.0
                impact_level = "UNKNOWN_HAZARD"

            results.append(
                HazardImpactResult(
                    zone_id=zone.zone_id,
                    time_to_impact_minutes=adj_arrival,
                    hazard_severity_index=adj_severity,
                    impact_level=impact_level,
                    calculation_ref=engine_run_id,
                )
            )

        receipt = EngineCalculationReceipt(
            engine_run_id=engine_run_id,
            engine_id=EngineId.HAZARD_ENGINE,
            engine_version=ENGINE_VERSION,
            input_digest=digest_bytes,
            computed_at=now,
            deterministic=True,
        )

        return results, receipt
