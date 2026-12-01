"""CHIEF Hierarchical Orchestrator implementing CHIEFCoordinatorPort & ScenarioOrchestrationPort (INT-202)."""

from __future__ import annotations

import uuid
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

from tts_contracts import (
    CANONICAL_SIMULATION_NOTICE,
    AgentExecutionTraceEntry,
    AgentRoleId,
    DivisionAssessment,
    DivisionId,
    EngineCalculationReceipt,
    EvacuationPlanResponse,
    EvacuationWave,
    OfficialApprovalRequest,
    OfficialApprovalResponse,
    PlanLifecycleStatus,
    ProviderType,
    SafetyInvariantResult,
    SafetyRuleSeverity,
    SafetyVerificationReport,
    ScenarioCatalogResponse,
    ScenarioRunRequest,
)

from app.agents import DeterministicToolRegistry, register_engine_adapter_tools
from app.divisions import (
    CommunicationAndAccessibilityDivision,
    EnvironmentalIntelligenceDivision,
    HumanEvacuationDivision,
    IndependentSafetyDivision,
    LivestockAndResourcesDivision,
)
from app.engine_adapters.port import EngineAdapterPort
from app.persistence import (
    AuthenticatedPrincipal,
    PersistenceConflictError,
    SqlAlchemyPersistenceStore,
)
from app.providers import (
    LLMProviderPort,
    PredictionProviderRegistry,
    get_default_provider_registry,
)
from app.safety import MANDATORY_SAFETY_RULES, SafetyVerifier, SafetyVerifierPort
from app.services.orchestration_port import ScenarioOrchestrationPort

from .coordinator import (
    CoordinatorTask,
    DeterministicCoordinator,
    ExecutionEvent,
    ExecutionState,
)
from .interfaces import CHIEFCoordinatorPort
from .planning import build_bounded_chief_plan


class CHIEFCoordinator(CHIEFCoordinatorPort, ScenarioOrchestrationPort):
    """Master hierarchical supervisor orchestrating DIV-01..DIV-05 via DeterministicCoordinator."""

    def __init__(
        self,
        engine_adapter: EngineAdapterPort,
        provider_registry: PredictionProviderRegistry | None = None,
        safety_verifier: SafetyVerifierPort | None = None,
        llm_provider: LLMProviderPort | None = None,
        persistence_store: SqlAlchemyPersistenceStore | None = None,
    ) -> None:
        self._engine_adapter = engine_adapter
        self._providers = provider_registry or get_default_provider_registry()
        self._verifier = safety_verifier or SafetyVerifier()
        self._llm = llm_provider
        self._store = persistence_store
        self._coordinator = DeterministicCoordinator(max_workers=3)
        self._plans_cache: dict[str, EvacuationPlanResponse] = {}
        self._execution_records: dict[str, Any] = {}
        self._execution_events: dict[str, list[ExecutionEvent]] = {}
        self.last_execution_id: str | None = None
        self.last_execution_mode: str = "chief_deterministic_fallback"

    def list_scenarios(
        self, provider_type: ProviderType | None = None
    ) -> ScenarioCatalogResponse:
        scenarios = self._providers.list_all_scenarios(provider_type)
        return ScenarioCatalogResponse(
            scenarios=scenarios,
            total=len(scenarios),
            simulation_notice=CANONICAL_SIMULATION_NOTICE,
        )

    def get_plan(self, plan_id: str) -> EvacuationPlanResponse:
        if self._store is not None:
            persisted = self._store.get_plan(plan_id)
            if persisted is not None:
                return persisted
        if plan_id in self._plans_cache:
            return self._plans_cache[plan_id]
        raise KeyError(f"Plan '{plan_id}' not found.")

    def get_safety_report(self, plan_id: str) -> SafetyVerificationReport:
        return self.get_plan(plan_id).safety_verification

    def get_execution_events(
        self, execution_id: str, after_sequence: int = 0
    ) -> list[tuple[int, ExecutionEvent]]:
        """Return (sequence, event) pairs for execution_id strictly after after_sequence."""
        events = self._execution_events.get(execution_id, [])
        return [
            (seq, evt)
            for seq, evt in enumerate(events, start=1)
            if seq > after_sequence
        ]

    def get_execution_status(self, execution_id: str) -> dict[str, Any]:
        """Return execution status summary without exposing hidden reasoning or secrets."""
        record = self._execution_records.get(execution_id)
        if record is None:
            raise KeyError(f"Execution '{execution_id}' not found.")
        return {
            "execution_id": record.execution_id,
            "state": record.state.value,
            "execution_mode": self.last_execution_mode,
            "event_count": len(record.events),
            "started_at": record.started_at.isoformat(),
            "completed_at": record.completed_at.isoformat() if record.completed_at else None,
            "chief_reasoning": getattr(self, "_execution_reasoning", {}).get(execution_id),
        }

    def submit_official_approval(
        self,
        plan_id: str,
        approval: OfficialApprovalRequest,
        principal: AuthenticatedPrincipal | None = None,
        expected_plan_digest: str | None = None,
    ) -> OfficialApprovalResponse:
        if principal is None:
            raise PersistenceConflictError(
                "UNAUTHORIZED_OFFICIAL",
                "Server-verified AuthenticatedPrincipal is required for official approval.",
            )
        if self._store is not None:
            from app.persistence import compute_plan_digest as _full_digest

            digest_to_check = expected_plan_digest
            if digest_to_check is None:
                # Derive full store digest when called via ScenarioOrchestrationService
                existing = self._store.get_plan(plan_id)
                if existing is not None:
                    digest_to_check = _full_digest(existing)
            resp = self._store.approve_plan_atomically(
                plan_id=plan_id,
                principal=principal,
                request=approval,
                expected_plan_digest=digest_to_check,
                expected_world_state_version=approval.expected_world_state_version,
                expected_plan_revision=approval.expected_plan_revision,
            )
            persisted = self._store.get_plan(plan_id)
            if persisted is not None:
                self._plans_cache[plan_id] = persisted
            return resp
        raise PersistenceConflictError(
            "PERSISTENCE_REQUIRED",
            "Official approval requires configured SQLAlchemy persistence store.",
        )

    def advance_world_state(
        self, scenario_id: str, state_payload: dict[str, object]
    ) -> int:
        """Advance world-state version and invalidate prior unapproved plans for scenario_id."""
        if self._store is None:
            return 1
        new_version = self._store.create_world_state_snapshot(
            scenario_id, state_payload, invalidate_existing=True
        )
        for pid, cached in list(self._plans_cache.items()):
            if cached.scenario_id == scenario_id:
                reloaded = self._store.get_plan(pid)
                if reloaded is not None:
                    self._plans_cache[pid] = reloaded
        return new_version

    def execute_scenario(self, request: ScenarioRunRequest) -> EvacuationPlanResponse:
        return self.run_scenario(request)

    def run_scenario(self, request: ScenarioRunRequest) -> EvacuationPlanResponse:
        effective_request = request
        if self._store is not None:
            ws_payload = self._store.get_active_world_state_payload(request.scenario_id)
            if ws_payload:
                ws_blocked = [
                    str(s)
                    for s in (
                        ws_payload.get("newly_blocked_segments")
                        or ws_payload.get("blocked_road_segment_ids")
                        or []
                    )
                    if isinstance(s, str) and s.strip()
                ]
                if ws_blocked:
                    merged_blocked = sorted(set(request.blocked_road_segment_ids) | set(ws_blocked))
                    effective_request = effective_request.model_copy(
                        update={"blocked_road_segment_ids": merged_blocked}
                    )
                ws_closures = ws_payload.get("segment_closure_times") or {}
                if isinstance(ws_closures, dict) and ws_closures:
                    merged_closures = {
                        **{str(k): float(v) for k, v in ws_closures.items()},
                        **effective_request.segment_closure_times,
                    }
                    effective_request = effective_request.model_copy(
                        update={"segment_closure_times": merged_closures}
                    )

        tool_registry = DeterministicToolRegistry()
        register_engine_adapter_tools(tool_registry, self._engine_adapter)
        chief_plan = build_bounded_chief_plan(
            llm_provider=self._llm,
            scenario_id=effective_request.scenario_id,
            blocked_segments=effective_request.blocked_road_segment_ids,
            allowed_tools={
                "engine.hazard.assess",
                "engine.routing.evaluate",
                "engine.shelter.allocate",
                "engine.tts.evaluate",
            },
        )

        div1 = EnvironmentalIntelligenceDivision(self._providers, tool_registry)
        div2 = HumanEvacuationDivision(tool_registry)
        div3 = LivestockAndResourcesDivision()
        div4 = CommunicationAndAccessibilityDivision(self._llm)
        div5 = IndependentSafetyDivision(self._verifier)

        plan_id = f"PLAN-CHIEF-{uuid.uuid4().hex[:10].upper()}"
        event_key = f"{effective_request.scenario_id}:{uuid.uuid4().hex[:8]}"

        def _run_div1(_ctx: Mapping[str, Any]) -> dict[str, Any]:
            dataset, snapshot, impacts, receipt, assessment = div1.run(effective_request)
            return {
                "dataset": dataset,
                "snapshot": snapshot,
                "impacts": impacts,
                "receipt": receipt,
                "assessment": assessment,
            }

        def _run_div2(ctx: Mapping[str, Any]) -> dict[str, Any]:
            d1 = ctx["div1"]
            routes, tts, allocs, receipts, assessment = div2.run(
                d1["dataset"],
                d1["snapshot"],
                d1["impacts"],
                effective_request.safety_buffer_minutes,
                segment_closure_times=effective_request.segment_closure_times,
            )
            return {
                "routes": routes,
                "tts": tts,
                "allocations": allocs,
                "receipts": receipts,
                "assessment": assessment,
            }

        def _run_div3(ctx: Mapping[str, Any]) -> dict[str, Any]:
            d1 = ctx["div1"]
            if div3.has_synthetic_inputs(d1["dataset"]):
                d2 = ctx["div2"]
                assessment, livestock, receipt = div3.run_demo(
                    d1["dataset"], d1["snapshot"], d1["impacts"],
                    d2["routes"], d2["allocations"], d2["tts"], effective_request,
                )
                return {"assessment": assessment, "livestock": livestock, "receipt": receipt}
            if (
                chief_plan.accepted
                and chief_plan.draft is not None
                and DivisionId.DIV_03 not in chief_plan.draft.prioritized_divisions
            ):
                return {
                    "assessment": DivisionAssessment(
                        division_id=DivisionId.DIV_03,
                        lead_agent=div3.lead_agent,
                        summary="Skipped by bounded CHIEF execution plan (DIV-03 not prioritized).",
                        referenced_calculation_ids=[ctx["div1"]["receipt"].engine_run_id],
                        warnings=["SKIPPED_BY_CHIEF_PLAN"],
                        completed_at=datetime.now(UTC),
                    )
                }
            assessment = div3.run(d1["dataset"], [d1["receipt"].engine_run_id])
            return {"assessment": assessment}

        def _run_div4(ctx: Mapping[str, Any]) -> dict[str, Any]:
            d1 = ctx["div1"]
            d2 = ctx["div2"]
            all_receipts: list[EngineCalculationReceipt] = [d1["receipt"], *d2["receipts"]]
            ref_ids = [r.engine_run_id for r in all_receipts]
            waves: list[EvacuationWave] = []
            for idx, tts in enumerate(d2["tts"], start=1):
                target_shelters = [
                    a.shelter_id for a in d2["allocations"] if a.zone_id == tts.zone_id
                ] or [d1["dataset"].shelters[0].shelter_id]
                if (
                    tts.evacuation_feasible
                    and tts.time_to_safety_minutes is not None
                    and tts.safety_margin_minutes is not None
                ):
                    summary = (
                        f"Wave {idx}: {tts.zone_id} status={tts.evacuation_status.value}, "
                        f"T_safety={tts.time_to_safety_minutes}m vs T_impact={tts.time_to_impact_minutes}m "
                        f"(margin={tts.safety_margin_minutes}m)."
                    )
                else:
                    summary = (
                        f"Wave {idx}: {tts.zone_id} status={tts.evacuation_status.value}, "
                        f"NO FEASIBLE EVACUATION ROUTE (prep_only={tts.preparation_estimate_minutes}m, "
                        f"T_impact={tts.time_to_impact_minutes}m; transit/TTS/margin unavailable)."
                    )
                waves.append(
                    EvacuationWave(
                        wave_number=idx,
                        zone_ids=[tts.zone_id],
                        staging_start_offset_minutes=float((idx - 1) * 10),
                        target_shelter_ids=target_shelters,
                        instruction_summary=summary,
                        calculation_refs=[tts.calculation_ref],
                    )
                )
            briefing, assessment, mode = div4.run(d1["dataset"], waves, ref_ids)
            return {
                "waves": waves,
                "briefing": briefing,
                "assessment": assessment,
                "mode": mode,
                "receipts": all_receipts,
            }

        def _run_mandatory_safety(ctx: Mapping[str, Any]) -> bool:
            d1 = ctx["div1"]
            d2 = ctx["div2"]
            d3 = ctx["div3"]
            d4 = ctx["div4"]

            placeholder_report = SafetyVerificationReport(
                report_id=f"SAFE-PEND-{plan_id[-8:]}",
                plan_id=plan_id,
                verified_by=AgentRoleId.SAFETY_VERIFIER,
                passed=False,
                invariant_results=[
                    SafetyInvariantResult(
                        rule_id=rule_id,
                        rule_name=rule_id,
                        passed=False,
                        severity=SafetyRuleSeverity.CRITICAL,
                        details="Pending independent verification.",
                    )
                    for rule_id in MANDATORY_SAFETY_RULES
                ],
                blocking_reasons=["Pending independent verification."],
                verified_at=datetime.now(UTC),
                override_permitted=False,
            )
            now = datetime.now(UTC)
            trace = [
                AgentExecutionTraceEntry(
                    agent_id=AgentRoleId.CHIEF_COORDINATOR,
                    scope="CHIEF",
                    action=f"Dispatched scenario '{request.scenario_id}' across DIV-01..DIV-05.",
                    tool_invocations=[a.tool_id for a in tool_registry.get_audit_log()],
                    timestamp=now,
                )
            ]
            candidate = EvacuationPlanResponse(
                plan_id=plan_id,
                scenario_id=request.scenario_id,
                lifecycle_status=PlanLifecycleStatus.ENGINE_COMPUTED,
                data_provenance=d1["snapshot"].data_provenance,
                is_simulated=d1["snapshot"].is_simulated,
                simulation_notice=CANONICAL_SIMULATION_NOTICE,
                created_at=now,
                engine_receipts=d4["receipts"] + ([d3["receipt"]] if "receipt" in d3 else []),
                livestock_plan=d3.get("livestock"),
                hazard_impacts=d1["impacts"],
                route_assessments=d2["routes"],
                zone_tts_results=d2["tts"],
                shelter_allocations=d2["allocations"],
                evacuation_waves=d4["waves"],
                division_assessments=[
                    d1["assessment"],
                    d2["assessment"],
                    d3["assessment"],
                    d4["assessment"],
                    # Temporary placeholder replaced after DIV-05 runs
                    d4["assessment"].model_copy(
                        update={
                            "division_id": DivisionId.DIV_05,
                            "lead_agent": AgentRoleId.SAFETY_VERIFIER,
                        }
                    ),
                ],
                agent_trace=trace,
                executive_briefing=d4["briefing"],
                safety_verification=placeholder_report,
                official_approval=None,
            )

            report, div5_assessment = div5.run(candidate, d1["dataset"])
            final_status = (
                PlanLifecycleStatus.PENDING_OFFICIAL_APPROVAL
                if report.passed
                else PlanLifecycleStatus.SAFETY_CHECK_BLOCKED
            )
            ws_version = 1
            if self._store is not None:
                import hashlib
                import json

                state_payload: dict[str, object] = {
                    "blocked_segments": sorted(request.blocked_road_segment_ids),
                    "severity_multiplier": request.severity_multiplier,
                    "safety_buffer_minutes": request.safety_buffer_minutes,
                }
                if request.segment_closure_times:
                    state_payload["reviewed_segment_closure_times"] = request.segment_closure_times
                desired_digest = hashlib.sha256(
                    json.dumps(state_payload, sort_keys=True).encode("utf-8")
                ).hexdigest()
                existing_v = self._store.get_active_world_state_version(request.scenario_id)
                existing_digest = self._store.get_active_world_state_digest(request.scenario_id)
                if existing_v is None or existing_digest != desired_digest:
                    ws_version = self.advance_world_state(request.scenario_id, state_payload)
                else:
                    ws_version = existing_v

            final_plan = candidate.model_copy(
                update={
                    "lifecycle_status": final_status,
                    "safety_verification": report,
                    "world_state_version": ws_version,
                    "execution_mode": d4["mode"],
                    "expires_at": now + timedelta(minutes=30),
                    "division_assessments": [
                        d1["assessment"],
                        d2["assessment"],
                        d3["assessment"],
                        d4["assessment"],
                        div5_assessment,
                    ],
                }
            )
            self._plans_cache[plan_id] = final_plan
            self.last_execution_mode = d4["mode"]

            if self._store is not None:
                self._store.save_plan(
                    final_plan,
                    world_state_version=ws_version,
                    execution_mode=d4["mode"],
                    is_fixture_backed=False,
                    expires_at=final_plan.expires_at,
                )
                self._store.append_operational_event(
                    scenario_id=final_plan.scenario_id,
                    event_type="chief.plan_proposed",
                    actor_id="AGT-01",
                    plan_id=final_plan.plan_id,
                    execution_id=final_plan.execution_id,
                    payload={
                        "plan_mode": chief_plan.plan_mode,
                        "provider_identity": chief_plan.provider_identity,
                        "accepted": chief_plan.accepted,
                        "fallback_reason": chief_plan.fallback_reason,
                    },
                )
                self._store.append_operational_event(
                    scenario_id=final_plan.scenario_id,
                    event_type="scenario.executed",
                    actor_id=request.requested_by,
                    plan_id=final_plan.plan_id,
                    execution_id=final_plan.execution_id,
                    payload={
                        "execution_mode": d4["mode"],
                        "world_state_version": ws_version,
                        "blocked_road_segment_ids": effective_request.blocked_road_segment_ids,
                    },
                )
                self._store.append_operational_event(
                    scenario_id=final_plan.scenario_id,
                    event_type="safety.verdict",
                    actor_id="AGT-07",
                    plan_id=final_plan.plan_id,
                    execution_id=final_plan.execution_id,
                    payload={
                        "passed": report.passed,
                        "lifecycle_status": final_plan.lifecycle_status.value,
                        "blocking_reasons": report.blocking_reasons,
                    },
                )
            return report.passed

        tasks = [
            CoordinatorTask(
                task_id="div1",
                agent_id=AgentRoleId.EXPOSURE_ASSESSOR,
                handler=_run_div1,
            ),
            CoordinatorTask(
                task_id="div2",
                agent_id=AgentRoleId.SHELTER_ALLOCATOR,
                handler=_run_div2,
                depends_on=("div1",),
            ),
            CoordinatorTask(
                task_id="div3",
                agent_id=AgentRoleId.OPERATIONS_PLANNER,
                handler=_run_div3,
                depends_on=("div1", "div2"),
            ),
            CoordinatorTask(
                task_id="div4",
                agent_id=AgentRoleId.PUBLIC_BRIEFING_LIAISON,
                handler=_run_div4,
                depends_on=("div1", "div2", "div3"),
            ),
        ]
        safety_task = CoordinatorTask(
            task_id="div5_safety",
            agent_id=AgentRoleId.SAFETY_VERIFIER,
            handler=_run_mandatory_safety,
            is_mandatory_safety=True,
        )

        record = self._coordinator.execute_plan(event_key, tasks, safety_task)
        self.last_execution_id = record.execution_id
        self._execution_records[record.execution_id] = record
        self._execution_events[record.execution_id] = record.events
        if not hasattr(self, "_execution_reasoning"):
            self._execution_reasoning: dict[str, dict[str, Any]] = {}
        self._execution_reasoning[record.execution_id] = {
            "plan_mode": chief_plan.plan_mode,
            "provider_identity": chief_plan.provider_identity,
            "accepted": chief_plan.accepted,
            "fallback_reason": chief_plan.fallback_reason,
            "risk_assessment": chief_plan.draft.risk_assessment if chief_plan.draft else None,
            "prioritized_divisions": (
                [d.value for d in chief_plan.draft.prioritized_divisions]
                if chief_plan.draft
                else ["DIV-01", "DIV-02", "DIV-03", "DIV-04", "DIV-05"]
            ),
            "selected_tools": (
                list(chief_plan.draft.selected_tools)
                if chief_plan.draft
                else [
                    "engine.hazard.assess",
                    "engine.routing.evaluate",
                    "engine.shelter.allocate",
                    "engine.tts.evaluate",
                ]
            ),
            "rationale": (
                chief_plan.draft.rationale
                if chief_plan.draft
                else "Deterministic canonical DAG execution."
            ),
        }
        if plan_id in self._plans_cache:
            updated_plan = self._plans_cache[plan_id].model_copy(
                update={"execution_id": record.execution_id}
            )
            self._plans_cache[plan_id] = updated_plan
            if self._store is not None:
                self._store.save_plan(
                    updated_plan,
                    world_state_version=updated_plan.world_state_version,
                    execution_mode=self.last_execution_mode,
                    is_fixture_backed=False,
                    expires_at=updated_plan.expires_at,
                )
        if self._store is not None:
            self._store.save_execution_record(record, self.last_execution_mode)

        if record.state == ExecutionState.FAILED or plan_id not in self._plans_cache:
            raise RuntimeError(f"CHIEF execution failed: {record.errors}")
        return self._plans_cache[plan_id]
