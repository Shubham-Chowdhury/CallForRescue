"""Bounded CHIEF execution planning with mandatory deterministic guardrails."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from tts_contracts import DivisionId

from app.providers import LLMProviderError, LLMProviderPort

MANDATORY_DIVISIONS: frozenset[DivisionId] = frozenset(
    {DivisionId.DIV_01, DivisionId.DIV_02, DivisionId.DIV_05}
)
CANONICAL_EXECUTION_DAG: tuple[str, ...] = ("div1", "div2", "div3", "div4", "div5")


class ExecutionPlanDraft(BaseModel):
    """Structured LLM proposal for bounded CHIEF task priorities and tool selection."""

    model_config = ConfigDict(extra="forbid")

    risk_assessment: str = Field(..., min_length=10, max_length=600)
    prioritized_divisions: list[DivisionId] = Field(..., min_length=3, max_length=5)
    selected_tools: list[str] = Field(..., min_length=1, max_length=10)
    rationale: str = Field(..., min_length=10, max_length=600)


class ChiefExecutionPlan(BaseModel):
    """Validated CHIEF execution plan recording LLM acceptance or deterministic fallback."""

    model_config = ConfigDict(extra="forbid")

    plan_mode: Literal["llm_bounded_plan", "deterministic_fallback"]
    provider_identity: str
    accepted: bool
    fallback_reason: str | None = None
    draft: ExecutionPlanDraft | None = None
    enforced_dag: tuple[str, ...] = CANONICAL_EXECUTION_DAG


def validate_execution_plan_draft(
    draft: ExecutionPlanDraft,
    allowed_tools: set[str],
) -> list[str]:
    """Validate LLM-proposed execution plan against mandatory divisions and tool registry."""
    errors: list[str] = []
    missing_divs = MANDATORY_DIVISIONS - set(draft.prioritized_divisions)
    if missing_divs:
        errors.append(
            f"Missing mandatory divisions: {sorted(d.value for d in missing_divs)}"
        )
    disallowed_tools = [t for t in draft.selected_tools if t not in allowed_tools]
    if disallowed_tools:
        errors.append(f"Unpermitted tools requested: {disallowed_tools}")
    return errors


def build_bounded_chief_plan(
    *,
    llm_provider: LLMProviderPort | None,
    scenario_id: str,
    blocked_segments: list[str],
    allowed_tools: set[str],
) -> ChiefExecutionPlan:
    """Request a bounded ExecutionPlanDraft from Gemini, falling back deterministically on error."""
    if llm_provider is None or not llm_provider.is_live_provider:
        return ChiefExecutionPlan(
            plan_mode="deterministic_fallback",
            provider_identity="deterministic",
            accepted=False,
            fallback_reason="No live LLM provider configured.",
        )

    prompt = (
        f"Propose a bounded CHIEF execution plan for scenario '{scenario_id}' "
        f"(blocked_segments={blocked_segments}). "
        f"You MUST include mandatory divisions DIV-01, DIV-02, DIV-05 and select tools "
        f"strictly from: {sorted(allowed_tools)}. Do not invent numeric outputs."
    )
    try:
        draft = llm_provider.generate_structured(prompt, ExecutionPlanDraft)
    except LLMProviderError as exc:
        return ChiefExecutionPlan(
            plan_mode="deterministic_fallback",
            provider_identity=llm_provider.provider_name,
            accepted=False,
            fallback_reason=f"LLM provider error: {exc}",
        )

    errors = validate_execution_plan_draft(draft, allowed_tools)
    if errors:
        return ChiefExecutionPlan(
            plan_mode="deterministic_fallback",
            provider_identity=llm_provider.provider_name,
            accepted=False,
            fallback_reason="; ".join(errors),
        )

    return ChiefExecutionPlan(
        plan_mode="llm_bounded_plan",
        provider_identity=llm_provider.provider_name,
        accepted=True,
        draft=draft,
    )
