"""Common enumerations, provenance constants, and geographic primitives."""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

CONTRACT_VERSION = "3.0.0"

CANONICAL_SIMULATION_NOTICE = (
    "PROTOTYPE DECISION-SUPPORT OUTPUT: Generated from historical or simulated "
    "scenario data. Not a verified real-world emergency forecast. Requires "
    "independent safety verification and authorized human official approval "
    "before publication."
)


class StrictContractModel(BaseModel):
    """Base model forbidding unexpected fields on shared contracts."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DataProvenance(str, Enum):
    """Origin classification for hazard, scenario, and infrastructure datasets."""

    SIMULATED = "simulated"
    HISTORICAL_REPLAY = "historical_replay"
    VERIFIED_EXTERNAL_SANDBOX = "verified_external_sandbox"


class ProviderType(str, Enum):
    """Pluggable prediction provider plugin categories."""

    HISTORICAL_REPLAY = "historical_replay"
    SYNTHETIC_SIMULATION = "synthetic_simulation"
    EXTERNAL_ADAPTER = "external_adapter"


class DivisionId(str, Enum):
    """Five Intelligence Divisions under CHIEF."""

    DIV_01 = "DIV-01"
    DIV_02 = "DIV-02"
    DIV_03 = "DIV-03"
    DIV_04 = "DIV-04"
    DIV_05 = "DIV-05"


class AgentRoleId(str, Enum):
    """Eight Core Agent Roles in Time-to-Safety V3.0."""

    CHIEF_COORDINATOR = "AGT-01"
    HAZARD_ANALYST = "AGT-02"
    EXPOSURE_ASSESSOR = "AGT-03"
    ROUTE_STRATEGIST = "AGT-04"
    SHELTER_ALLOCATOR = "AGT-05"
    OPERATIONS_PLANNER = "AGT-06"
    SAFETY_VERIFIER = "AGT-07"
    PUBLIC_BRIEFING_LIAISON = "AGT-08"


class EngineId(str, Enum):
    """Four Deterministic Computational Engines."""

    HAZARD_ENGINE = "ENG-01"
    ROUTING_ENGINE = "ENG-02"
    TTS_ENGINE = "ENG-03"
    SHELTER_ENGINE = "ENG-04"


class ZoneEvacuationStatus(str, Enum):
    """Deterministic Time-to-Safety evacuation feasibility status."""

    SAFE_MARGIN = "SAFE_MARGIN"
    TIGHT_MARGIN = "TIGHT_MARGIN"
    CRITICAL_DEFICIT = "CRITICAL_DEFICIT"
    SHELTER_IN_PLACE_REQUIRED = "SHELTER_IN_PLACE_REQUIRED"


class RoadSegmentStatus(str, Enum):
    """Availability status of a road network segment."""

    OPEN = "OPEN"
    CONGESTED = "CONGESTED"
    RESTRICTED = "RESTRICTED"
    CLOSED = "CLOSED"
    FLOODED = "FLOODED"


class PlanLifecycleStatus(str, Enum):
    """Mandatory safety and human-approval lifecycle state machine."""

    DRAFT = "DRAFT"
    ENGINE_COMPUTED = "ENGINE_COMPUTED"
    SAFETY_CHECK_PASSED = "SAFETY_CHECK_PASSED"
    SAFETY_CHECK_BLOCKED = "SAFETY_CHECK_BLOCKED"
    PENDING_OFFICIAL_APPROVAL = "PENDING_OFFICIAL_APPROVAL"
    APPROVED_FOR_PUBLICATION = "APPROVED_FOR_PUBLICATION"
    REJECTED_BY_OFFICIAL = "REJECTED_BY_OFFICIAL"


class SafetyRuleSeverity(str, Enum):
    """Severity level for an independent safety check invariant."""

    INFO = "INFO"
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"


class ApprovalDecision(str, Enum):
    """Authorized human official sign-off decision."""

    APPROVE = "APPROVE"
    REJECT = "REJECT"


class GeoPoint(StrictContractModel):
    """WGS-84 geographic coordinate."""

    lat: float = Field(..., ge=-90.0, le=90.0)
    lon: float = Field(..., ge=-180.0, le=180.0)


class EngineCalculationReceipt(StrictContractModel):
    """Immutable audit receipt produced by each deterministic engine run."""

    engine_run_id: str = Field(..., min_length=6)
    engine_id: EngineId
    engine_version: str = Field(..., min_length=1)
    input_digest: str = Field(..., min_length=16)
    computed_at: datetime
    deterministic: Literal[True] = True
