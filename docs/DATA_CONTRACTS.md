# DATA CONTRACTS — Time-to-Safety V3.0

**Canonical Model Package**: `contracts/python/tts_contracts/` (`tts-contracts` v3.0.0)  
**JSON Schemas**: `contracts/json_schema/*.schema.json`  
**Status**: Frozen Baseline (Phase 00)

---

## 1. Core Enumerations

| Enum | Canonical Values | Meaning |
|---|---|---|
| `DataProvenance` | `simulated`, `historical_replay`, `verified_external_sandbox` | Source provenance of scenario/hazard inputs |
| `ProviderType` | `historical_replay`, `synthetic_simulation`, `external_adapter` | Prediction provider plugin category |
| `DivisionId` | `DIV-01`, `DIV-02`, `DIV-03`, `DIV-04`, `DIV-05` | Five Intelligence Divisions |
| `AgentRoleId` | `AGT-01` .. `AGT-08` | Eight Core Agent Roles |
| `EngineId` | `ENG-01`, `ENG-02`, `ENG-03`, `ENG-04` | Four Deterministic Computational Engines |
| `ZoneEvacuationStatus` | `SAFE_MARGIN`, `TIGHT_MARGIN`, `CRITICAL_DEFICIT`, `SHELTER_IN_PLACE_REQUIRED` | Deterministic Time-to-Safety classification |
| `RoadSegmentStatus` | `OPEN`, `CONGESTED`, `RESTRICTED`, `CLOSED`, `FLOODED` | Road network edge availability |
| `PlanLifecycleStatus` | `DRAFT`, `ENGINE_COMPUTED`, `SAFETY_CHECK_PASSED`, `SAFETY_CHECK_BLOCKED`, `PENDING_OFFICIAL_APPROVAL`, `APPROVED_FOR_PUBLICATION`, `REJECTED_BY_OFFICIAL` | Mandatory safety & human-approval state machine |
| `SafetyRuleSeverity` | `INFO`, `WARNING`, `CRITICAL` | `CRITICAL` failures trigger `SAFETY_CHECK_BLOCKED` |
| `ApprovalDecision` | `APPROVE`, `REJECT` | Authorized human official action |

---

## 2. Lineage & Anti-Hallucination Contract (`calculation_ref`)

Every deterministic calculation executed by `ENG-01`..`ENG-04` returns an `EngineCalculationReceipt`:
- `engine_run_id` (`str`, e.g., `"eng-03-run-9f12a"`)
- `engine_id` (`EngineId`)
- `engine_version` (`str`)
- `input_digest` (`str`, SHA-256 hex digest of canonical input payload)
- `computed_at` (`datetime`, UTC)
- `deterministic` (`Literal[True]`)

All numeric metrics in `ZoneTimeToSafetyResult`, `RouteAssessment`, and `ShelterAllocation` MUST include `calculation_ref` referencing a matching `engine_run_id` in `EvacuationPlanResponse.engine_receipts`.

---

## 3. Canonical Domain Entities

### 3.1 Scenario & Infrastructure Inputs (`scenarios.py`)
- `GeoPoint`: `lat` (-90..90), `lon` (-180..180)
- `PopulationZone`: `zone_id`, `name`, `centroid`, `total_population`, `vulnerable_population`, `critical_facilities`, `baseline_mobilization_minutes`, `baseline_clearance_minutes`
- `RoadSegment`: `segment_id`, `from_node`, `to_node`, `distance_km`, `base_travel_minutes`, `capacity_vehicles_per_hour`, `status` (`RoadSegmentStatus`)
- `ShelterFacility`: `shelter_id`, `name`, `location`, `total_capacity`, `occupied_capacity`, `available_capacity` (`<= total_capacity - occupied_capacity`), `has_medical_support`, `has_backup_power`
- `HazardFeedSnapshot`: `snapshot_id`, `scenario_id`, `provider_id`, `provider_type`, `data_provenance`, `is_simulated`, `provenance_label`, `generated_at`, `zone_impacts` (`dict[str, float]` or structured entries)
- `ScenarioDataset`: complete scenario bundle stored in `data/historical/` or `data/scenarios/`.

### 3.2 Engine Outputs (`engines.py`)
- `HazardImpactResult` (`ENG-01`): `zone_id`, `time_to_impact_minutes`, `hazard_severity_index` (0.0..1.0), `impact_level`, `calculation_ref`
- `RouteAssessment` (`ENG-02`): `route_id`, `zone_id`, `destination_shelter_id`, `segment_ids`, `total_distance_km`, `estimated_transit_minutes`, `congestion_factor`, `is_available`, `blocked_segments`, `calculation_ref`
- `ZoneTimeToSafetyResult` (`ENG-03`): `zone_id`, `mobilization_minutes`, `clearance_minutes`, `transit_minutes`, `safety_buffer_minutes`, `time_to_safety_minutes`, `time_to_impact_minutes`, `safety_margin_minutes`, `evacuation_status` (`ZoneEvacuationStatus`), `calculation_ref`
- `ShelterAllocation` (`ENG-04`): `shelter_id`, `zone_id`, `assigned_population`, `shelter_available_capacity`, `utilization_ratio` (0.0..1.0), `unassigned_overflow`, `calculation_ref`

### 3.3 Agent & Division Outputs (`agents.py`)
- `DivisionAssessment`: `division_id` (`DivisionId`), `lead_agent` (`AgentRoleId`), `summary`, `referenced_calculation_ids` (`list[str]`), `warnings` (`list[str]`), `completed_at`
- `AgentExecutionTraceEntry`: `agent_id` (`AgentRoleId`), `division_id` (`DivisionId | Literal["CHIEF", "INDEPENDENT_GATE", "BRIEFING_APPROVAL"]`), `action`, `tool_invocations` (`list[str]`), `timestamp`

### 3.4 Safety & Approval Outputs (`safety.py`)
- `SafetyInvariantResult`: `rule_id` (`SAFE-01`..`SAFE-06`), `rule_name`, `passed`, `severity`, `details`
- `SafetyVerificationReport`: `report_id`, `plan_id`, `verified_by` (`Literal["AGT-07"]`), `passed`, `invariant_results`, `blocking_reasons`, `verified_at`, `override_permitted` (`Literal[False]`)
- `OfficialApprovalRecord`: `approval_id`, `plan_id`, `official_id`, `official_name`, `official_role`, `decision`, `rationale`, `acknowledges_simulation_prototype` (`Literal[True]`), `decided_at`, `plan_digest`

---

## 4. Time-to-Safety Mathematical Definition (Contractual)

For every evacuated zone $z$:
- $\text{TTS}_z = T_{\text{mobilization}}(z) + T_{\text{clearance}}(z) + T_{\text{transit}}(z) + T_{\text{buffer}}$
- $\text{Margin}_z = T_{\text{impact}}(z) - \text{TTS}_z$
- Classification (`ENG-03` & checked by `SAFE-04`):
  - No viable open route OR $\text{Margin}_z < -15.0$: `SHELTER_IN_PLACE_REQUIRED`
  - $-15.0 \le \text{Margin}_z < 0.0$: `CRITICAL_DEFICIT`
  - $0.0 \le \text{Margin}_z < 15.0$: `TIGHT_MARGIN`
  - $\text{Margin}_z \ge 15.0$: `SAFE_MARGIN`
