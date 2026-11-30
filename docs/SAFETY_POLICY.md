# SAFETY POLICY — Time-to-Safety V3.0

**Policy Classification**: Mandatory / Non-Overridable  
**Enforcing Component**: `AGT-07` (`safety_verifier`) in `backend/app/safety/`  
**Last Updated**: 2026-11-30  

---

## 1. Fundamental Safety Posture

Time-to-Safety V3.0 is a **research and decision-support prototype** operating exclusively with **historical disaster replay data or simulated scenario data**.

1. **No Real-World Forecast Misrepresentation**: No output, API payload, briefing, or UI view may ever state or imply that simulated/historical data represents an active, verified real-world meteorological, hydrological, or civil-defense forecast.
2. **No Autonomous Publication**: AI agents may generate verified candidate plans (`PENDING_OFFICIAL_APPROVAL`), but **only an authorized human official** can transition a plan to `APPROVED_FOR_PUBLICATION`.
3. **Fail-Closed Principle**: If any engine fails, any lineage reference is missing, or any safety verifier dependency raises an error, the system MUST fail closed to `SAFETY_CHECK_BLOCKED`.

---

## 2. Prohibition on LLM Numeric Fabrication

LLM-based agents (`AGT-01`..`AGT-06`, `AGT-08`) are **strictly prohibited** from computing, estimating, interpolating, or inventing:
- Hazard arrival times (`time_to_impact_minutes`) or severity scores
- Evacuation deadlines, mobilization times, clearance times, or `time_to_safety_minutes`
- Safety margins (`safety_margin_minutes`)
- Road segment status, route distances, or transit durations
- Population counts or vulnerable cohort headcounts
- Shelter capacities, available beds, or allocation counts

Every quantitative metric in any division assessment or final `EvacuationPlanResponse` MUST reference a valid `calculation_ref` (`engine_run_id`) present in `engine_receipts`.

---

## 3. Non-Overridable Safety Invariants (`SAFE-01` .. `SAFE-06`)

`AGT-07` (`safety_verifier`) evaluates all six invariants deterministically on every candidate plan:

| Rule ID | Name | Verification Condition | Failure Severity |
|---|---|---|---|
| `SAFE-01` | **Provenance & Simulation Notice Integrity** | `is_simulated` is explicit (`true` for `simulated` / `historical_replay`); `simulation_notice` is non-empty and matches canonical disclaimer rules | `CRITICAL` (`SAFETY_CHECK_BLOCKED`) |
| `SAFE-02` | **Deterministic Lineage Completeness** | Every zone TTS evaluation, route assessment, and shelter allocation holds a `calculation_ref` that exists in `engine_receipts` with matching `engine_id` | `CRITICAL` (`SAFETY_CHECK_BLOCKED`) |
| `SAFE-03` | **Shelter Capacity Conservation** | For every shelter allocation, `0 <= assigned_population <= available_capacity` and total allocated equals sum of zone shelter assignments | `CRITICAL` (`SAFETY_CHECK_BLOCKED`) |
| `SAFE-04` | **Time-to-Safety Honesty & Negative Margin Escalation** | Whenever `safety_margin_minutes < 0`, zone `evacuation_status` MUST be `CRITICAL_DEFICIT` or `SHELTER_IN_PLACE_REQUIRED` and cannot be labeled `SAFE_MARGIN` | `CRITICAL` (`SAFETY_CHECK_BLOCKED`) |
| `SAFE-05` | **Route Availability Integrity** | No recommended primary or fallback evacuation route traverses any edge marked `CLOSED` or `FLOODED` in the scenario hazard snapshot | `CRITICAL` (`SAFETY_CHECK_BLOCKED`) |
| `SAFE-06` | **Non-Published Initial State** | Newly synthesized plans MUST NOT emit `APPROVED_FOR_PUBLICATION` prior to a verified `OfficialApprovalRecord` | `CRITICAL` (`SAFETY_CHECK_BLOCKED`) |

---

## 4. Non-Overridable Authority Boundary

- `CHIEF` (`AGT-01`) **cannot** suppress, downgrade, retry-until-pass-by-relaxation, or bypass `AGT-07`.
- No API query parameter (`force=true`, `skip_safety=true`, etc.) may exist in `API_CONTRACTS.md` or `backend/app/api/`.
- If `SafetyVerificationReport.passed == False`:
  - `EvacuationPlanResponse.lifecycle_status` MUST be `SAFETY_CHECK_BLOCKED`.
  - `POST /api/v1/plans/{plan_id}/approval` MUST reject approval attempts with HTTP `409 Conflict` (`SAFETY_GATE_BLOCKED`).

---

## 5. Mandatory Human Official Approval Protocol

To transition `PENDING_OFFICIAL_APPROVAL` -> `APPROVED_FOR_PUBLICATION` (or `REJECTED_BY_OFFICIAL`):
1. The request must supply `official_id`, `official_name`, `official_role`, `decision`, and non-empty `rationale` (minimum 10 characters).
2. `acknowledges_simulation_prototype` must be explicitly `true`.
3. Every approval/rejection event is recorded immutably with UTC timestamp and `plan_digest` in `OfficialApprovalResponse`.
