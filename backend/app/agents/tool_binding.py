"""Deterministic Tool-Binding Framework for Time-to-Safety V3.0 (INT-103).

Enforces typed tool registration, agent-level authorization, Pydantic input/output
validation, EngineCalculationReceipt tracking, anti-fabrication reference checks,
timeouts, structured error handling, and immutable audit logging.
"""

from __future__ import annotations

import hashlib
import json
import threading
import uuid
from collections.abc import Callable, Iterable
from concurrent.futures import ThreadPoolExecutor
from concurrent.futures import TimeoutError as FuturesTimeoutError
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import Enum
from typing import Any

from pydantic import BaseModel, Field, ValidationError
from tts_contracts import (
    AgentRoleId,
    EngineCalculationReceipt,
    EngineId,
    HazardFeedSnapshot,
    HazardImpactResult,
    RouteAssessment,
    ScenarioDataset,
    ShelterAllocation,
    StrictContractModel,
    ZoneTimeToSafetyResult,
)

from app.engine_adapters.port import EngineAdapterPort


class ToolCategory(str, Enum):
    """Tool classification for authorization and auditing."""

    PREDICTION_FEED = "prediction_feed"
    DETERMINISTIC_ENGINE = "deterministic_engine"
    SAFETY_GATE = "safety_gate"
    PERSISTENCE = "persistence"
    COMMUNICATION = "communication"


class ToolCallStatus(str, Enum):
    """Outcome of a single tool invocation."""

    SUCCESS = "SUCCESS"
    UNAUTHORIZED = "UNAUTHORIZED"
    VALIDATION_ERROR = "VALIDATION_ERROR"
    TIMEOUT = "TIMEOUT"
    EXECUTION_ERROR = "EXECUTION_ERROR"


class ToolBindingError(Exception):
    """Base structured error raised by the deterministic tool-binding framework."""

    def __init__(self, code: str, message: str, tool_id: str | None = None) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.tool_id = tool_id


class UnauthorizedToolError(ToolBindingError):
    """Raised when an agent attempts to invoke a tool outside its permissions."""


class ToolValidationError(ToolBindingError):
    """Raised when tool input or output fails strict schema validation."""


class ToolTimeoutError(ToolBindingError):
    """Raised when a tool invocation exceeds its configured timeout."""


class FabricatedMetricError(ToolBindingError):
    """Raised when a numeric claim lacks a verified EngineCalculationReceipt."""


class ToolAuditRecord(StrictContractModel):
    """Immutable audit log entry for every tool invocation attempt."""

    call_id: str
    tool_id: str
    agent_id: AgentRoleId
    status: ToolCallStatus
    started_at: datetime
    completed_at: datetime
    duration_ms: float = Field(..., ge=0.0)
    input_digest: str
    calculation_run_id: str | None = None
    error_code: str | None = None
    error_message: str | None = None


class ToolInvocationResult(StrictContractModel):
    """Structured result returned by DeterministicToolRegistry.invoke."""

    call_id: str
    tool_id: str
    agent_id: AgentRoleId
    output: Any
    receipt: EngineCalculationReceipt | None = None
    audit_record: ToolAuditRecord


@dataclass(frozen=True)
class ToolDefinition:
    """Typed tool specification with explicit agent permissions and timeout."""

    tool_id: str
    description: str
    category: ToolCategory
    allowed_agents: frozenset[AgentRoleId]
    input_model: type[BaseModel]
    output_model: type[BaseModel]
    handler: Callable[[Any], Any]
    timeout_seconds: float = 5.0
    requires_calculation_receipt: bool = False
    expected_engine_id: EngineId | None = None


class CalculationLedger:
    """Tracks deterministic EngineCalculationReceipts and blocks unbacked claims."""

    def __init__(self) -> None:
        self._receipts: dict[str, EngineCalculationReceipt] = {}

    def record_receipt(self, receipt: EngineCalculationReceipt) -> None:
        """Record an immutable engine calculation receipt."""
        self._receipts[receipt.engine_run_id] = receipt

    def get_receipt(self, calculation_ref: str) -> EngineCalculationReceipt | None:
        """Look up a recorded receipt by engine_run_id."""
        return self._receipts.get(calculation_ref)

    def all_receipts(self) -> list[EngineCalculationReceipt]:
        """Return all recorded receipts in insertion order."""
        return list(self._receipts.values())

    def verify_ref(
        self,
        calculation_ref: str,
        expected_engine_id: EngineId | None = None,
    ) -> EngineCalculationReceipt:
        """Verify that calculation_ref exists in the ledger and matches engine_id."""
        receipt = self._receipts.get(calculation_ref)
        if receipt is None:
            raise FabricatedMetricError(
                code="UNBACKED_CALCULATION_REF",
                message=(
                    f"Calculation reference '{calculation_ref}' is not backed by any "
                    "recorded EngineCalculationReceipt."
                ),
            )
        if expected_engine_id is not None and receipt.engine_id != expected_engine_id:
            raise FabricatedMetricError(
                code="ENGINE_RECEIPT_MISMATCH",
                message=(
                    f"Calculation reference '{calculation_ref}' belongs to "
                    f"'{receipt.engine_id.value}', expected '{expected_engine_id.value}'."
                ),
            )
        return receipt

    def verify_no_unbacked_claims(
        self,
        claims: Iterable[tuple[str, EngineId | None]],
    ) -> None:
        """Verify a batch of (calculation_ref, expected_engine_id) tuples."""
        for calc_ref, expected_engine in claims:
            self.verify_ref(calc_ref, expected_engine)


def _compute_payload_digest(payload: Any) -> str:
    if isinstance(payload, BaseModel):
        raw = payload.model_dump(mode="json")
    else:
        raw = payload
    encoded = json.dumps(raw, sort_keys=True, default=str).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class DeterministicToolRegistry:
    """Central typed tool registry enforcing permissions, validation, timeouts, and audits."""

    def __init__(self, ledger: CalculationLedger | None = None) -> None:
        self._tools: dict[str, ToolDefinition] = {}
        self._audit_log: list[ToolAuditRecord] = []
        self.ledger = ledger or CalculationLedger()

    def register(self, tool: ToolDefinition) -> None:
        """Register a typed tool definition."""
        if not tool.tool_id:
            raise ValueError("tool_id cannot be empty")
        if tool.timeout_seconds <= 0:
            raise ValueError("timeout_seconds must be positive")
        self._tools[tool.tool_id] = tool

    def list_tools_for_agent(self, agent_id: AgentRoleId) -> list[ToolDefinition]:
        """Return only tools the specified agent role is authorized to invoke."""
        return [t for t in self._tools.values() if agent_id in t.allowed_agents]

    def get_audit_log(self) -> list[ToolAuditRecord]:
        """Return immutable copy of recorded tool-call audit records."""
        return list(self._audit_log)

    def authorize(self, agent_id: AgentRoleId, tool_id: str) -> ToolDefinition:
        """Verify tool existence and agent authorization."""
        tool = self._tools.get(tool_id)
        if tool is None:
            raise UnauthorizedToolError(
                code="UNKNOWN_TOOL",
                message=f"Tool '{tool_id}' is not registered.",
                tool_id=tool_id,
            )
        if agent_id not in tool.allowed_agents:
            raise UnauthorizedToolError(
                code="UNAUTHORIZED_TOOL_ACCESS",
                message=f"Agent '{agent_id.value}' is not authorized to invoke '{tool_id}'.",
                tool_id=tool_id,
            )
        return tool

    def invoke(
        self,
        agent_id: AgentRoleId,
        tool_id: str,
        payload: dict[str, Any] | BaseModel,
    ) -> ToolInvocationResult:
        """Authorize, validate, execute with timeout, verify receipts, and audit a tool call."""
        call_id = f"call-{uuid.uuid4().hex[:12]}"
        started_at = datetime.now(UTC)
        input_digest = _compute_payload_digest(payload)

        def _record_failure(
            status: ToolCallStatus,
            code: str,
            message: str,
        ) -> ToolAuditRecord:
            completed_at = datetime.now(UTC)
            duration_ms = max(0.0, (completed_at - started_at).total_seconds() * 1000.0)
            record = ToolAuditRecord(
                call_id=call_id,
                tool_id=tool_id,
                agent_id=agent_id,
                status=status,
                started_at=started_at,
                completed_at=completed_at,
                duration_ms=round(duration_ms, 3),
                input_digest=input_digest,
                error_code=code,
                error_message=message,
            )
            self._audit_log.append(record)
            return record

        try:
            tool = self.authorize(agent_id, tool_id)
        except UnauthorizedToolError as exc:
            _record_failure(ToolCallStatus.UNAUTHORIZED, exc.code, exc.message)
            raise

        try:
            raw_data = payload.model_dump() if isinstance(payload, BaseModel) else payload
            validated_input = tool.input_model.model_validate(raw_data)
        except ValidationError as exc:
            msg = f"Input validation failed for '{tool_id}': {exc.error_count()} error(s)."
            _record_failure(ToolCallStatus.VALIDATION_ERROR, "INPUT_VALIDATION_ERROR", msg)
            raise ToolValidationError("INPUT_VALIDATION_ERROR", msg, tool_id=tool_id) from exc

        # Isolate input copy so a timed-out background worker cannot mutate caller objects,
        # and guard commit with an abort flag so late results never enter CalculationLedger.
        isolated_input = tool.input_model.model_validate(validated_input.model_dump())
        aborted = threading.Event()
        executor = ThreadPoolExecutor(max_workers=1)
        future = executor.submit(tool.handler, isolated_input)
        try:
            raw_output = future.result(timeout=tool.timeout_seconds)
        except FuturesTimeoutError as exc:
            aborted.set()
            future.cancel()
            executor.shutdown(wait=False, cancel_futures=True)
            msg = f"Tool '{tool_id}' exceeded timeout of {tool.timeout_seconds}s."
            _record_failure(ToolCallStatus.TIMEOUT, "TOOL_TIMEOUT", msg)
            raise ToolTimeoutError("TOOL_TIMEOUT", msg, tool_id=tool_id) from exc
        except ToolBindingError as exc:
            aborted.set()
            executor.shutdown(wait=False, cancel_futures=True)
            _record_failure(ToolCallStatus.EXECUTION_ERROR, exc.code, exc.message)
            raise
        except Exception as exc:
            aborted.set()
            executor.shutdown(wait=False, cancel_futures=True)
            msg = f"Tool '{tool_id}' raised {type(exc).__name__}: {exc}"
            _record_failure(ToolCallStatus.EXECUTION_ERROR, "TOOL_EXECUTION_ERROR", msg)
            raise ToolBindingError("TOOL_EXECUTION_ERROR", msg, tool_id=tool_id) from exc
        else:
            executor.shutdown(wait=True)

        if aborted.is_set():
            raise ToolTimeoutError("TOOL_TIMEOUT", f"Tool '{tool_id}' aborted.", tool_id=tool_id)

        try:
            validated_output = tool.output_model.model_validate(raw_output)
        except ValidationError as exc:
            msg = f"Output validation failed for '{tool_id}': {exc.error_count()} error(s)."
            _record_failure(ToolCallStatus.VALIDATION_ERROR, "OUTPUT_VALIDATION_ERROR", msg)
            raise ToolValidationError("OUTPUT_VALIDATION_ERROR", msg, tool_id=tool_id) from exc

        receipt: EngineCalculationReceipt | None = getattr(validated_output, "receipt", None)
        if tool.requires_calculation_receipt:
            if not isinstance(receipt, EngineCalculationReceipt):
                msg = f"Tool '{tool_id}' must return a valid EngineCalculationReceipt."
                _record_failure(ToolCallStatus.VALIDATION_ERROR, "MISSING_ENGINE_RECEIPT", msg)
                raise FabricatedMetricError("MISSING_ENGINE_RECEIPT", msg, tool_id=tool_id)
            if tool.expected_engine_id is not None and receipt.engine_id != tool.expected_engine_id:
                msg = (
                    f"Tool '{tool_id}' returned receipt for '{receipt.engine_id.value}', "
                    f"expected '{tool.expected_engine_id.value}'."
                )
                _record_failure(ToolCallStatus.VALIDATION_ERROR, "ENGINE_RECEIPT_MISMATCH", msg)
                raise FabricatedMetricError("ENGINE_RECEIPT_MISMATCH", msg, tool_id=tool_id)
            self.ledger.record_receipt(receipt)

        completed_at = datetime.now(UTC)
        duration_ms = max(0.0, (completed_at - started_at).total_seconds() * 1000.0)
        audit_record = ToolAuditRecord(
            call_id=call_id,
            tool_id=tool_id,
            agent_id=agent_id,
            status=ToolCallStatus.SUCCESS,
            started_at=started_at,
            completed_at=completed_at,
            duration_ms=round(duration_ms, 3),
            input_digest=input_digest,
            calculation_run_id=receipt.engine_run_id if receipt else None,
        )
        self._audit_log.append(audit_record)
        return ToolInvocationResult(
            call_id=call_id,
            tool_id=tool_id,
            agent_id=agent_id,
            output=validated_output,
            receipt=receipt,
            audit_record=audit_record,
        )


# ------------------------------------------------------------------------------
# Typed EngineAdapterPort Tool Wrappers (ENG-01 .. ENG-04)
# ------------------------------------------------------------------------------


class HazardEngineInput(StrictContractModel):
    dataset: ScenarioDataset
    snapshot: HazardFeedSnapshot
    severity_multiplier: float = Field(default=1.0, ge=0.5, le=2.5)


class HazardEngineOutput(StrictContractModel):
    impacts: list[HazardImpactResult]
    receipt: EngineCalculationReceipt


class RoutingEngineInput(StrictContractModel):
    dataset: ScenarioDataset
    blocked_segment_ids: list[str] = Field(default_factory=list)
    segment_closure_times: dict[str, float] = Field(default_factory=dict)
    safety_buffer_minutes: float = Field(default=10.0, ge=0.0, le=60.0)


class RoutingEngineOutput(StrictContractModel):
    routes: list[RouteAssessment]
    receipt: EngineCalculationReceipt


class TTSEngineInput(StrictContractModel):
    dataset: ScenarioDataset
    hazard_impacts: list[HazardImpactResult]
    routes: list[RouteAssessment]
    safety_buffer_minutes: float = Field(default=10.0, ge=0.0, le=60.0)
    shelter_allocations: list[ShelterAllocation] | None = None


class TTSEngineOutput(StrictContractModel):
    zone_tts_results: list[ZoneTimeToSafetyResult]
    receipt: EngineCalculationReceipt


class ShelterEngineInput(StrictContractModel):
    dataset: ScenarioDataset
    routes: list[RouteAssessment]
    hazard_impacts: list[HazardImpactResult] = Field(..., min_length=1)
    safety_buffer_minutes: float = Field(default=10.0, ge=0.0, le=60.0)


class ShelterEngineOutput(StrictContractModel):
    allocations: list[ShelterAllocation]
    receipt: EngineCalculationReceipt


def register_engine_adapter_tools(
    registry: DeterministicToolRegistry,
    adapter: EngineAdapterPort,
) -> None:
    """Bind ENG-01..ENG-04 on EngineAdapterPort with strict agent role permissions."""
    registry.register(
        ToolDefinition(
            tool_id="engine.hazard.evaluate",
            description="Invoke ENG-01 deterministic hazard impact & lead-time engine.",
            category=ToolCategory.DETERMINISTIC_ENGINE,
            allowed_agents=frozenset({AgentRoleId.EXPOSURE_ASSESSOR, AgentRoleId.ROUTE_STRATEGIST}),
            input_model=HazardEngineInput,
            output_model=HazardEngineOutput,
            handler=lambda inp: {
                "impacts": (res := adapter.run_hazard_engine(inp.dataset, inp.snapshot, inp.severity_multiplier))[0],
                "receipt": res[1],
            },
            requires_calculation_receipt=True,
            expected_engine_id=EngineId.HAZARD_ENGINE,
        )
    )
    registry.register(
        ToolDefinition(
            tool_id="engine.routing.compute",
            description="Invoke ENG-02 deterministic evacuation graph routing engine.",
            category=ToolCategory.DETERMINISTIC_ENGINE,
            allowed_agents=frozenset({AgentRoleId.SHELTER_ALLOCATOR, AgentRoleId.OPERATIONS_PLANNER}),
            input_model=RoutingEngineInput,
            output_model=RoutingEngineOutput,
            handler=lambda inp: {
                "routes": (
                    res := adapter.run_routing_engine(
                        inp.dataset,
                        inp.blocked_segment_ids,
                        segment_closure_times=inp.segment_closure_times or None,
                        safety_buffer_minutes=inp.safety_buffer_minutes,
                    )
                )[0],
                "receipt": res[1],
            },
            requires_calculation_receipt=True,
            expected_engine_id=EngineId.ROUTING_ENGINE,
        )
    )
    registry.register(
        ToolDefinition(
            tool_id="engine.tts.compute",
            description="Invoke ENG-03 deterministic Time-to-Safety margin engine.",
            category=ToolCategory.DETERMINISTIC_ENGINE,
            allowed_agents=frozenset({AgentRoleId.SHELTER_ALLOCATOR}),
            input_model=TTSEngineInput,
            output_model=TTSEngineOutput,
            handler=lambda inp: {
                "zone_tts_results": (
                    res := adapter.run_tts_engine(
                        inp.dataset,
                        inp.hazard_impacts,
                        inp.routes,
                        inp.safety_buffer_minutes,
                        inp.shelter_allocations,
                    )
                )[0],
                "receipt": res[1],
            },
            requires_calculation_receipt=True,
            expected_engine_id=EngineId.TTS_ENGINE,
        )
    )
    registry.register(
        ToolDefinition(
            tool_id="engine.shelter.allocate",
            description="Invoke ENG-04 deterministic capacity-constrained shelter engine.",
            category=ToolCategory.DETERMINISTIC_ENGINE,
            allowed_agents=frozenset({AgentRoleId.SHELTER_ALLOCATOR, AgentRoleId.OPERATIONS_PLANNER}),
            input_model=ShelterEngineInput,
            output_model=ShelterEngineOutput,
            handler=lambda inp: {
                "allocations": (
                    res := adapter.run_shelter_engine(
                        inp.dataset,
                        inp.routes,
                        hazard_impacts=inp.hazard_impacts,
                        safety_buffer_minutes=inp.safety_buffer_minutes,
                    )
                )[0],
                "receipt": res[1],
            },
            requires_calculation_receipt=True,
            expected_engine_id=EngineId.SHELTER_ENGINE,
        )
    )
