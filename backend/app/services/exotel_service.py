"""Exotel Voice & SMS notification service with mandatory safety and freshness gates."""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import uuid
from datetime import UTC, datetime
from typing import Any
from urllib.parse import urlencode, urlsplit

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session
from tts_contracts import ApprovalDecision, EvacuationPlanResponse, PlanLifecycleStatus

from app.persistence.database import transactional_session
from app.persistence.models import (
    CommunicationDispatchRecord,
    FieldReportRecord,
    NotificationRecipientRecord,
    OperationalEventRecord,
)
from app.persistence.repository import SqlAlchemyPersistenceStore, compute_plan_digest

_EXOTEL_STATUS_MAP: dict[str, str] = {
    "queued": "QUEUED",
    "ringing": "RINGING",
    "in-progress": "ANSWERED",
    "completed": "COMPLETED",
    "no-answer": "UNANSWERED",
    "busy": "BUSY",
    "failed": "FAILED",
    "canceled": "CANCELLED",
    "cancelled": "CANCELLED",
}


_TERMINAL_STATUSES = {"COMPLETED", "UNANSWERED", "BUSY", "FAILED", "CANCELLED"}
_STATUS_ORDER = {
    "DISPATCHING": 0,
    "SUBMISSION_UNKNOWN": 0,
    "PROVIDER_ACCEPTED": 1,
    "QUEUED": 2,
    "RINGING": 3,
    "ANSWERED": 4,
}
_GUIDANCE_STATUSES = set(_STATUS_ORDER) | {"COMPLETED"}


def _advance_transport(row: CommunicationDispatchRecord, status: str) -> None:
    if row.transport_status not in _TERMINAL_STATUSES and (
        status in _TERMINAL_STATUSES
        or _STATUS_ORDER.get(status, -1) >= _STATUS_ORDER.get(row.transport_status, -1)
    ):
        row.transport_status = status


def authenticate_webhook(token: str | None) -> None:
    expected = os.getenv("EXOTEL_WEBHOOK_TOKEN", "")
    if not expected or not hmac.compare_digest(
        (token or "").encode(), expected.encode()
    ):
        raise PermissionError("Invalid or missing Exotel webhook token.")


def _create_exotel_http_client(timeout: float = 15.0) -> httpx.Client:
    """Create the HTTP client used for outbound Exotel API requests."""
    return httpx.Client(timeout=timeout)


def _callback_settings_ready() -> bool:
    base = urlsplit(os.getenv("EXOTEL_CALLBACK_BASE_URL", ""))
    return bool(
        base.scheme == "https"
        and base.hostname
        and base.path in {"", "/"}
        and not (base.username or base.password or base.query or base.fragment)
        and os.getenv("EXOTEL_WEBHOOK_TOKEN")
        and os.getenv("EXOTEL_APP_ID", "").isdigit()
    )


def mask_phone(phone: str) -> str:
    """Mask phone number for operational views and logs, retaining only last 4 digits."""
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) <= 4:
        return "****"
    return f"{'*' * (len(digits) - 4)}{digits[-4:]}"


def get_exotel_status() -> dict[str, Any]:
    """Return server-side Exotel configuration status without exposing secrets."""
    configured = bool(
        os.getenv("EXOTEL_API_KEY")
        and os.getenv("EXOTEL_API_TOKEN")
        and os.getenv("EXOTEL_SID")
        and os.getenv("EXOTEL_CALLER_ID")
        and _callback_settings_ready()
    )
    return {
        "voice_configured": configured,
        "sms_configured": False,
        "sms_status": "CUSTOM_EMERGENCY_SMS_UNAVAILABLE_DLT_40300",
        "subdomain": os.getenv("EXOTEL_SUBDOMAIN", "api.exotel.com"),
        "caller_id": os.getenv("EXOTEL_CALLER_ID"),
        "app_id": os.getenv("EXOTEL_APP_ID"),
    }


class ExotelCommunicationsService:
    """Manages opted-in recipients, safety-gated voice dispatch, and DTMF callbacks."""

    def __init__(
        self,
        store: SqlAlchemyPersistenceStore,
        http_client: httpx.Client | None = None,
    ) -> None:
        self._store = store
        self._http = http_client

    def upsert_recipient(
        self,
        *,
        recipient_id: str,
        phone_number: str,
        scenario_id: str,
        zone_id: str,
        preferred_language: str = "en",
        voice_enabled: bool = True,
        sms_enabled: bool = False,
        consent_confirmed: bool = False,
        is_active: bool = True,
    ) -> dict[str, Any]:
        now = datetime.now(UTC)
        with self._store._lock, transactional_session(self._store._factory) as session:
            rec = session.execute(
                select(NotificationRecipientRecord).where(
                    NotificationRecipientRecord.recipient_id == recipient_id
                )
            ).scalar_one_or_none()
            if rec is None:
                rec = NotificationRecipientRecord(
                    recipient_id=recipient_id,
                    phone_number=phone_number,
                    scenario_id=scenario_id,
                    zone_id=zone_id,
                    preferred_language=preferred_language,
                    voice_enabled=voice_enabled,
                    sms_enabled=sms_enabled,
                    consent_confirmed=consent_confirmed,
                    is_active=is_active,
                    created_at=now,
                    updated_at=now,
                )
                session.add(rec)
            else:
                rec.phone_number = phone_number
                rec.scenario_id = scenario_id
                rec.zone_id = zone_id
                rec.preferred_language = preferred_language
                rec.voice_enabled = voice_enabled
                rec.sms_enabled = sms_enabled
                rec.consent_confirmed = consent_confirmed
                rec.is_active = is_active
                rec.updated_at = now
            session.flush()
            return self._recipient_to_dict(rec)

    def list_recipients(self, scenario_id: str | None = None) -> list[dict[str, Any]]:
        with transactional_session(self._store._factory) as session:
            stmt = select(NotificationRecipientRecord)
            if scenario_id:
                stmt = stmt.where(
                    NotificationRecipientRecord.scenario_id == scenario_id
                )
            rows = session.execute(stmt).scalars().all()
            return [self._recipient_to_dict(r) for r in rows]

    def delete_recipient(self, recipient_id: str) -> bool:
        with self._store._lock, transactional_session(self._store._factory) as session:
            rec = session.execute(
                select(NotificationRecipientRecord).where(
                    NotificationRecipientRecord.recipient_id == recipient_id
                )
            ).scalar_one_or_none()
            if rec is None:
                return False
            session.delete(rec)
            return True

    def _validate_plan(self, plan: EvacuationPlanResponse) -> None:
        if not plan.is_simulated:
            raise ValueError(
                "SIMULATION_REQUIRED: Voice dispatch is available for simulations only."
            )
        if not plan.safety_verification.passed:
            raise ValueError(
                "SAFETY_GATE_BLOCKED: Plan did not pass independent safety verification."
            )
        approval = plan.official_approval
        if (
            plan.lifecycle_status != PlanLifecycleStatus.APPROVED_FOR_PUBLICATION
            or approval is None
            or approval.plan_id != plan.plan_id
            or approval.decision != ApprovalDecision.APPROVE
        ):
            raise ValueError(
                "UNAPPROVED_PLAN: Official approval is required before voice dispatch."
            )
        if plan.invalidated_at is not None:
            raise ValueError(
                "INVALIDATED_PLAN: Plan has been invalidated by world-state changes."
            )
        expires_at = plan.expires_at
        if expires_at is None or (
            expires_at if expires_at.tzinfo else expires_at.replace(tzinfo=UTC)
        ) <= datetime.now(UTC):
            raise ValueError("EXPIRED_PLAN: Plan expiry is missing or has passed.")
        if (
            self._store.get_active_world_state_version(plan.scenario_id)
            != plan.world_state_version
        ):
            raise ValueError(
                "STALE_WORLD_STATE: The approved world state is no longer active."
            )
        if approval.plan_digest != compute_plan_digest(plan):
            raise ValueError(
                "STALE_APPROVAL: Official approval does not match the current plan."
            )

    def approved_voice_message(self, plan: EvacuationPlanResponse, zone_id: str) -> str:
        """Render spoken guidance from the approved wave and its verified zone facts."""
        self._validate_plan(plan)
        zone = next(
            (item for item in plan.zone_tts_results if item.zone_id == zone_id), None
        )
        wave = next(
            (item for item in plan.evacuation_waves if zone_id in item.zone_ids), None
        )
        if (
            zone is None
            or wave is None
            or zone.calculation_ref not in wave.calculation_refs
        ):
            raise ValueError(
                "MISSING_VOICE_GUIDANCE: No approved guidance exists for this zone."
            )

        parts = [
            "This is a CallForRescue simulation exercise, not a real emergency.",
            f"Your registered population zone is {zone_id}.",
        ]
        if not zone.evacuation_feasible:
            parts.append(
                "The approved plan identifies no feasible evacuation route for your zone."
            )
        else:
            allocations = [
                item for item in plan.shelter_allocations if item.zone_id == zone_id
            ]
            shelters = {
                item.shelter_id for item in allocations if item.assigned_population > 0
            }
            route = next(
                (
                    item
                    for item in plan.route_assessments
                    if item.zone_id == zone_id
                    and item.is_available
                    and not item.blocked_segments
                    and item.route_id == zone.recommended_route_id
                ),
                None,
            )
            if (
                route
                and shelters == {route.destination_shelter_id}
                and shelters <= set(wave.target_shelter_ids)
                and all(item.unassigned_overflow == 0 for item in allocations)
            ):
                parts.append(
                    f"The approved route is {route.route_id}, toward shelter {route.destination_shelter_id}."
                )
            else:
                parts.append(
                    "The approved plan provides no single route and shelter assignment for this zone."
                )
            blocked = sorted(
                {
                    segment
                    for item in plan.route_assessments
                    if item.zone_id == zone_id
                    for segment in item.blocked_segments
                }
            )
            if blocked:
                parts.append(
                    f"The approved plan lists blocked road segments {', '.join(blocked)}."
                )
        parts.append(
            "Press 1 to acknowledge this message. Press 2 to request evacuation assistance. "
            "An assistance request records your need for review."
        )
        return " ".join(parts)

    def dispatch_voice_for_plan(
        self,
        *,
        plan: EvacuationPlanResponse,
        zone_id: str,
        official_id: str,
        recipient_id: str | None = None,
    ) -> list[dict[str, Any]]:
        """Submit at most one provider call per approved revision and eligible recipient."""
        now = datetime.now(UTC)
        message_text = self.approved_voice_message(plan, zone_id)
        msg_hash = hashlib.sha256(message_text.encode("utf-8")).hexdigest()
        if not get_exotel_status()["voice_configured"]:
            raise ValueError(
                "EXOTEL_NOT_READY: Configure the voice app and authenticated HTTPS callbacks."
            )

        with transactional_session(self._store._factory) as session:
            eligible = select(NotificationRecipientRecord).where(
                NotificationRecipientRecord.scenario_id == plan.scenario_id,
                NotificationRecipientRecord.zone_id == zone_id,
                NotificationRecipientRecord.is_active.is_(True),
                NotificationRecipientRecord.consent_confirmed.is_(True),
                NotificationRecipientRecord.voice_enabled.is_(True),
            )
            if recipient_id:
                eligible = eligible.where(
                    NotificationRecipientRecord.recipient_id == recipient_id
                )
            target_list = [r.recipient_id for r in session.scalars(eligible)]
        if recipient_id and not target_list:
            raise ValueError(
                "INELIGIBLE_RECIPIENT: The selected recipient is not opted in for this scenario and zone."
            )

        dispatches: list[dict[str, Any]] = []
        for rec_id in target_list:
            idem_key = f"{plan.plan_id}:rev{plan.plan_revision}:ws{plan.world_state_version}:{rec_id}:VOICE_CALL"
            with (
                self._store._lock,
                transactional_session(self._store._factory) as session,
            ):
                existing = session.execute(
                    select(CommunicationDispatchRecord).where(
                        CommunicationDispatchRecord.idempotency_key == idem_key
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    dispatches.append(self._dispatch_to_dict(existing))
                    continue

                current_plan = self._store.get_plan(plan.plan_id)
                if (
                    current_plan is None
                    or self.approved_voice_message(current_plan, zone_id)
                    != message_text
                    or (
                        current_plan.plan_revision != plan.plan_revision
                        or current_plan.world_state_version != plan.world_state_version
                    )
                ):
                    raise ValueError(
                        "STALE_APPROVAL: The plan changed before dispatch."
                    )
                recipient = session.get(NotificationRecipientRecord, rec_id)
                if recipient is None or not self._is_eligible(
                    recipient, plan.scenario_id, zone_id
                ):
                    continue
                phone = recipient.phone_number
                disp = CommunicationDispatchRecord(
                    dispatch_id=f"DSP-{uuid.uuid4().hex[:10].upper()}",
                    idempotency_key=idem_key,
                    plan_id=plan.plan_id,
                    plan_revision=plan.plan_revision,
                    world_state_version=plan.world_state_version,
                    scenario_id=plan.scenario_id,
                    zone_id=zone_id,
                    recipient_id=rec_id,
                    channel="VOICE_CALL",
                    language="en",
                    message_text=message_text,
                    message_hash=msg_hash,
                    transport_status="DISPATCHING",
                    acknowledgement_status="NONE",
                    created_at=now,
                    updated_at=now,
                )
                session.add(disp)
                session.flush()
                dispatch_id = disp.dispatch_id

            provider_sid, status, err = self._place_exotel_call(
                phone, dispatch_id=dispatch_id
            )
            with (
                self._store._lock,
                transactional_session(self._store._factory) as session,
            ):
                row = session.execute(
                    select(CommunicationDispatchRecord).where(
                        CommunicationDispatchRecord.dispatch_id == dispatch_id
                    )
                ).scalar_one()
                if (
                    provider_sid
                    and row.provider_sid
                    and row.provider_sid != provider_sid
                ):
                    err = "Exotel reported inconsistent call identifiers."
                elif provider_sid:
                    row.provider_sid = provider_sid
                _advance_transport(row, status)
                row.provider_error = err
                row.updated_at = datetime.now(UTC)
                session.add(
                    OperationalEventRecord(
                        event_id=f"EVT-{uuid.uuid4().hex[:12].upper()}",
                        scenario_id=plan.scenario_id,
                        event_type="communication.voice_dispatched",
                        actor_id=official_id,
                        plan_id=plan.plan_id,
                        payload_json=json.dumps(
                            {
                                "dispatch_id": row.dispatch_id,
                                "zone_id": zone_id,
                                "recipient_id": rec_id,
                                "transport_status": status,
                                "provider_sid": provider_sid,
                            },
                            sort_keys=True,
                        ),
                        created_at=datetime.now(UTC),
                    )
                )
                dispatches.append(self._dispatch_to_dict(row))
        return dispatches

    def _place_exotel_call(
        self, to_phone: str, dispatch_id: str | None = None
    ) -> tuple[str | None, str, str | None]:
        api_key = os.getenv("EXOTEL_API_KEY")
        api_token = os.getenv("EXOTEL_API_TOKEN")
        sid = os.getenv("EXOTEL_SID")
        caller_id = os.getenv("EXOTEL_CALLER_ID")
        app_id = os.getenv("EXOTEL_APP_ID")
        subdomain = os.getenv("EXOTEL_SUBDOMAIN", "api.exotel.com")
        callback_base = os.getenv("EXOTEL_CALLBACK_BASE_URL", "").rstrip("/")
        webhook_token = os.getenv("EXOTEL_WEBHOOK_TOKEN", "")
        if not (
            api_key and api_token and sid and caller_id and _callback_settings_ready()
        ):
            return None, "FAILED", "Exotel credentials not configured."

        url = f"https://{subdomain}/v1/Accounts/{sid}/Calls/connect.json"
        # Exotel Voice V1 Calls/connect.json requires an App Bazaar flow URL.
        exoml_url = f"https://my.exotel.com/{sid}/exoml/start_voice/{app_id}"
        payload: dict[str, str] = {
            "From": to_phone,
            "CallerId": caller_id,
            "Url": exoml_url,
            "CallType": "trans",
        }
        if dispatch_id:
            payload["CustomField"] = dispatch_id
        query = urlencode({"token": webhook_token, "dispatch_id": dispatch_id or ""})
        payload.update(
            {
                "StatusCallback": f"{callback_base}/api/v1/communications/exotel/callback?{query}",
                "StatusCallbackContentType": "application/json",
            }
        )
        try:
            if self._http is None:
                with _create_exotel_http_client(timeout=15.0) as client:
                    resp = client.post(url, auth=(api_key, api_token), data=payload)
            else:
                resp = self._http.post(url, auth=(api_key, api_token), data=payload)
            if resp.status_code >= 400:
                state = "SUBMISSION_UNKNOWN" if resp.status_code >= 500 else "FAILED"
                return None, state, f"Exotel returned HTTP {resp.status_code}."
            call_obj = resp.json()["Call"]
            call_sid = call_obj["Sid"]
            if not isinstance(call_sid, str) or not call_sid.strip():
                raise ValueError("Missing provider call identifier")
            raw_status = str(call_obj.get("Status") or "queued").lower()
            # The submission response can say in-progress before the recipient answers.
            if raw_status == "in-progress":
                return call_sid, "PROVIDER_ACCEPTED", None
            return call_sid, _EXOTEL_STATUS_MAP.get(raw_status, "PROVIDER_ACCEPTED"), None
        except (httpx.RequestError, KeyError, TypeError, ValueError):
            return (
                None,
                "SUBMISSION_UNKNOWN",
                "Exotel submission could not be confirmed.",
            )

    @staticmethod
    def _is_eligible(
        recipient: NotificationRecipientRecord, scenario_id: str, zone_id: str
    ) -> bool:
        return bool(
            recipient.is_active
            and recipient.consent_confirmed
            and recipient.voice_enabled
            and recipient.scenario_id == scenario_id
            and recipient.zone_id == zone_id
        )

    @staticmethod
    def _find_dispatch(
        session: Session, call_sid: str, dispatch_id: str
    ) -> CommunicationDispatchRecord:
        if not call_sid or len(call_sid) > 128:
            raise KeyError("Dispatch not found.")
        by_sid = session.scalar(
            select(CommunicationDispatchRecord).where(
                CommunicationDispatchRecord.provider_sid == call_sid,
            )
        )
        row = (
            session.get(CommunicationDispatchRecord, dispatch_id)
            if dispatch_id
            else by_sid
        )
        if (
            row is None
            or (by_sid is not None and by_sid.dispatch_id != row.dispatch_id)
            or (row.provider_sid and row.provider_sid != call_sid)
            or (
                not row.provider_sid
                and row.transport_status not in {"DISPATCHING", "SUBMISSION_UNKNOWN"}
            )
        ):
            raise KeyError("Dispatch not found.")
        return row

    def _current_guidance(
        self, session: Session, row: CommunicationDispatchRecord
    ) -> str:
        plan = self._store.get_plan(row.plan_id)
        recipient = session.get(NotificationRecipientRecord, row.recipient_id)
        if (
            plan is None
            or recipient is None
            or row.channel != "VOICE_CALL"
            or row.transport_status not in _GUIDANCE_STATUSES
            or plan.scenario_id != row.scenario_id
            or plan.plan_revision != row.plan_revision
            or plan.world_state_version != row.world_state_version
            or not self._is_eligible(recipient, row.scenario_id, row.zone_id)
        ):
            raise ValueError("Voice guidance is unavailable for this dispatch.")
        message = self.approved_voice_message(plan, row.zone_id)
        if (
            message != row.message_text
            or hashlib.sha256(message.encode()).hexdigest() != row.message_hash
        ):
            raise ValueError("The dispatch does not match the approved voice guidance.")
        return message

    def gather(self, call_sid: str, dispatch_id: str) -> str:
        with self._store._lock, transactional_session(self._store._factory) as session:
            row = self._find_dispatch(session, call_sid, dispatch_id)
            if row.transport_status == "COMPLETED":
                raise ValueError("The call has already ended.")
            message = self._current_guidance(session, row)
            row.provider_sid = call_sid
            _advance_transport(row, "ANSWERED")
            row.updated_at = datetime.now(UTC)
            return message

    def process_exotel_callback(
        self,
        *,
        call_sid: str,
        dispatch_id: str = "",
        status: str | None = None,
        digits: str | None = None,
    ) -> dict[str, Any]:
        """Apply a validated provider status or keypad response to its bound dispatch."""
        mapped = _EXOTEL_STATUS_MAP.get(status.lower()) if status else None
        valid_digits = {"1": "1", "2": "2", '"1"': "1", '"2"': "2"}
        clean_digits = valid_digits.get((digits or "").strip())
        if (digits is not None and clean_digits is None) or (
            not mapped and clean_digits is None
        ):
            raise ValueError("Unsupported Exotel call status or keypad input.")
        now = datetime.now(UTC)
        with self._store._lock, transactional_session(self._store._factory) as session:
            row = self._find_dispatch(session, call_sid, dispatch_id)
            if clean_digits:
                self._current_guidance(session, row)
            row.provider_sid = call_sid
            if mapped:
                _advance_transport(row, mapped)

            if clean_digits == "1":
                if row.acknowledgement_status == "NONE":
                    row.acknowledgement_status = "ACKNOWLEDGED"
            elif clean_digits == "2":
                row.acknowledgement_status = "ASSISTANCE_REQUESTED"
                # Idempotent assistance request creation
                assist_idem = f"ivr-assist:{row.dispatch_id}"
                existing_rpt = session.execute(
                    select(FieldReportRecord).where(
                        FieldReportRecord.client_submission_id == assist_idem
                    )
                ).scalar_one_or_none()
                if existing_rpt is None:
                    session.add(
                        FieldReportRecord(
                            report_id=f"RPT-{uuid.uuid4().hex[:10].upper()}",
                            client_submission_id=assist_idem,
                            scenario_id=row.scenario_id,
                            report_type="ASSISTANCE_REQUEST",
                            target_id=row.zone_id,
                            summary="IVR keypad option 2: resident requested evacuation assistance.",
                            submitted_by=f"ivr:{row.recipient_id}",
                            verification_status="PENDING_VERIFICATION",
                            created_at=now,
                        )
                    )
            row.updated_at = now
            session.flush()
            return self._dispatch_to_dict(row)

    def list_dispatches(self, scenario_id: str | None = None) -> list[dict[str, Any]]:
        with transactional_session(self._store._factory) as session:
            stmt = select(CommunicationDispatchRecord)
            if scenario_id:
                stmt = stmt.where(
                    CommunicationDispatchRecord.scenario_id == scenario_id
                )
            rows = (
                session.execute(
                    stmt.order_by(CommunicationDispatchRecord.created_at.desc())
                )
                .scalars()
                .all()
            )
            return [self._dispatch_to_dict(r) for r in rows]

    @staticmethod
    def _recipient_to_dict(rec: NotificationRecipientRecord) -> dict[str, Any]:
        return {
            "recipient_id": rec.recipient_id,
            "phone_masked": mask_phone(rec.phone_number),
            "scenario_id": rec.scenario_id,
            "zone_id": rec.zone_id,
            "preferred_language": rec.preferred_language,
            "voice_enabled": rec.voice_enabled,
            "sms_enabled": rec.sms_enabled,
            "consent_confirmed": rec.consent_confirmed,
            "is_active": rec.is_active,
        }

    @staticmethod
    def _dispatch_to_dict(row: CommunicationDispatchRecord) -> dict[str, Any]:
        return {
            "dispatch_id": row.dispatch_id,
            "plan_id": row.plan_id,
            "plan_revision": row.plan_revision,
            "world_state_version": row.world_state_version,
            "scenario_id": row.scenario_id,
            "zone_id": row.zone_id,
            "recipient_id": row.recipient_id,
            "channel": row.channel,
            "language": row.language,
            "message_hash": row.message_hash,
            "transport_status": row.transport_status,
            "acknowledgement_status": row.acknowledgement_status,
            "provider_sid": row.provider_sid,
            "provider_error": row.provider_error,
            "created_at": row.created_at.isoformat(),
            "updated_at": row.updated_at.isoformat(),
        }
