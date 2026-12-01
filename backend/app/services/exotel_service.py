"""Exotel Voice & SMS notification service with mandatory safety and freshness gates."""

from __future__ import annotations

import hashlib
import json
import os
import uuid
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import select, update
from tts_contracts import EvacuationPlanResponse, PlanLifecycleStatus

from app.persistence.database import transactional_session
from app.persistence.models import (
    CommunicationDispatchRecord,
    FieldReportRecord,
    NotificationRecipientRecord,
    OperationalEventRecord,
)
from app.persistence.repository import SqlAlchemyPersistenceStore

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
        consent_confirmed: bool = True,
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
                stmt = stmt.where(NotificationRecipientRecord.scenario_id == scenario_id)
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

    def dispatch_voice_for_plan(
        self,
        *,
        plan: EvacuationPlanResponse,
        zone_id: str,
        official_id: str,
    ) -> list[dict[str, Any]]:
        """Revalidate all 9 mandatory safety & freshness conditions, then dispatch voice calls."""
        now = datetime.now(UTC)
        if not plan.safety_verification.passed:
            raise ValueError("SAFETY_GATE_BLOCKED: Plan did not pass independent safety verification.")
        if plan.lifecycle_status != PlanLifecycleStatus.APPROVED_FOR_PUBLICATION or plan.official_approval is None:
            raise ValueError("UNAPPROVED_PLAN: Official approval is required before voice dispatch.")
        if plan.invalidated_at is not None:
            raise ValueError("INVALIDATED_PLAN: Plan has been invalidated by world-state changes.")
        if plan.expires_at is None:
            raise ValueError("MISSING_EXPIRY: Plan expiry is required for dispatch.")
        exp_utc = plan.expires_at if plan.expires_at.tzinfo is not None else plan.expires_at.replace(tzinfo=UTC)
        if now > exp_utc:
            raise ValueError("EXPIRED_PLAN: Plan has expired; re-run and re-approve before dispatch.")
        active_ws = self._store.get_active_world_state_version(plan.scenario_id)
        if active_ws is None or active_ws != plan.world_state_version:
            raise ValueError(
                f"STALE_WORLD_STATE: Plan world_state_version={plan.world_state_version} != active={active_ws}."
            )

        message_text = (
            f"This is a CallForRescue simulation exercise, not a real emergency. "
            f"An approved evacuation plan ({plan.plan_id}) is active for zone {zone_id}. "
            f"Press 1 to acknowledge, Press 2 to request assistance, Press 3 to repeat."
        )
        msg_hash = hashlib.sha256(message_text.encode("utf-8")).hexdigest()

        with transactional_session(self._store._factory) as session:
            recipients = session.execute(
                select(NotificationRecipientRecord).where(
                    NotificationRecipientRecord.scenario_id == plan.scenario_id,
                    NotificationRecipientRecord.zone_id == zone_id,
                    NotificationRecipientRecord.is_active.is_(True),
                    NotificationRecipientRecord.consent_confirmed.is_(True),
                    NotificationRecipientRecord.voice_enabled.is_(True),
                )
            ).scalars().all()
            target_list = [(r.recipient_id, r.phone_number, r.preferred_language) for r in recipients]

        dispatches: list[dict[str, Any]] = []
        for rec_id, phone, lang in target_list:
            idem_key = (
                f"{plan.plan_id}:rev{plan.plan_revision}:ws{plan.world_state_version}:{rec_id}:VOICE_CALL"
            )
            with self._store._lock, transactional_session(self._store._factory) as session:
                existing = session.execute(
                    select(CommunicationDispatchRecord).where(
                        CommunicationDispatchRecord.idempotency_key == idem_key
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    dispatches.append(self._dispatch_to_dict(existing))
                    continue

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
                    language=lang,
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

            provider_sid, status, err = self._place_exotel_call(phone, dispatch_id=dispatch_id)
            with self._store._lock, transactional_session(self._store._factory) as session:
                row = session.execute(
                    select(CommunicationDispatchRecord).where(
                        CommunicationDispatchRecord.dispatch_id == dispatch_id
                    )
                ).scalar_one()
                row.provider_sid = provider_sid
                row.transport_status = status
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
        app_id = os.getenv("EXOTEL_APP_ID", "1405261")
        subdomain = os.getenv("EXOTEL_SUBDOMAIN", "api.exotel.com")
        callback_base = os.getenv("EXOTEL_CALLBACK_BASE_URL", "").rstrip("/")
        webhook_token = os.getenv("EXOTEL_WEBHOOK_TOKEN", "")
        if not (api_key and api_token and sid and caller_id):
            return None, "FAILED", "Exotel credentials not configured."

        url = f"https://{subdomain}/v1/Accounts/{sid}/Calls/connect.json"
        if callback_base and dispatch_id:
            exoml_url = f"{callback_base}/api/v1/communications/exotel/exoml/{dispatch_id}"
        else:
            exoml_url = f"https://my.exotel.com/{sid}/exoml/start_voice/{app_id}"
        payload: dict[str, str] = {"From": to_phone, "CallerId": caller_id, "Url": exoml_url}
        if callback_base:
            payload["StatusCallback"] = (
                f"{callback_base}/api/v1/communications/exotel/callback?token={webhook_token}"
            )
        try:
            client = self._http or httpx.Client(timeout=15.0)
            resp = client.post(url, auth=(api_key, api_token), data=payload)
            if resp.status_code >= 400:
                return None, "FAILED", f"Exotel HTTP {resp.status_code}: {resp.text[:200]}"
            call_obj = resp.json().get("Call", {})
            call_sid = call_obj.get("Sid")
            raw_status = str(call_obj.get("Status") or "queued").lower()
            mapped = _EXOTEL_STATUS_MAP.get(raw_status, "PROVIDER_ACCEPTED")
            return call_sid, mapped, None
        except Exception as exc:  # noqa: BLE001
            return None, "FAILED", f"Exotel request error: {exc}"

    def process_exotel_callback(
        self,
        *,
        account_sid: str,
        call_sid: str,
        webhook_token: str | None = None,
        status: str | None = None,
        digits: str | None = None,
    ) -> dict[str, Any]:
        """Process Exotel status/DTMF callback idempotently with constant-time token & SID checks."""
        import hmac

        expected_sid = os.getenv("EXOTEL_SID")
        if expected_sid and not hmac.compare_digest(account_sid, expected_sid):
            raise PermissionError("Invalid Exotel AccountSid in callback.")
        expected_token = os.getenv("EXOTEL_WEBHOOK_TOKEN")
        if expected_token and not hmac.compare_digest(webhook_token or "", expected_token):
            raise PermissionError("Invalid or missing Exotel webhook token.")

        now = datetime.now(UTC)
        with self._store._lock, transactional_session(self._store._factory) as session:
            row = session.execute(
                select(CommunicationDispatchRecord).where(
                    CommunicationDispatchRecord.provider_sid == call_sid
                )
            ).scalar_one_or_none()
            if row is None:
                raise KeyError(f"Dispatch for CallSid '{call_sid}' not found.")

            if status:
                mapped = _EXOTEL_STATUS_MAP.get(status.lower())
                if mapped:
                    row.transport_status = mapped

            clean_digits = (digits or "").strip().strip('"')
            if clean_digits == "1":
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

    def cancel_pending_for_plan(self, plan_id: str) -> int:
        """Cancel QUEUED/DISPATCHING notifications when a plan becomes invalidated."""
        now = datetime.now(UTC)
        with self._store._lock, transactional_session(self._store._factory) as session:
            res = session.execute(
                update(CommunicationDispatchRecord)
                .where(
                    CommunicationDispatchRecord.plan_id == plan_id,
                    CommunicationDispatchRecord.transport_status.in_(["QUEUED", "DISPATCHING"]),
                )
                .values(transport_status="CANCELLED", updated_at=now)
            )
            return int(getattr(res, "rowcount", 0) or 0)

    def list_dispatches(self, scenario_id: str | None = None) -> list[dict[str, Any]]:
        with transactional_session(self._store._factory) as session:
            stmt = select(CommunicationDispatchRecord)
            if scenario_id:
                stmt = stmt.where(CommunicationDispatchRecord.scenario_id == scenario_id)
            rows = (
                session.execute(stmt.order_by(CommunicationDispatchRecord.created_at.desc()))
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
