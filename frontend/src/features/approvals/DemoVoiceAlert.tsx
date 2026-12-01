import { useEffect, useRef, useState } from "react";
import type {
  DemoOfficialSession,
  DemoVoiceDispatch,
  DemoVoiceReadiness,
  FetchTimeToSafetyApiClient,
} from "../../services/httpApiClient";
import type { EvacuationPlanResponse } from "../../types/contracts";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The demo action failed.";
}

export function useDemoSession(client?: FetchTimeToSafetyApiClient) {
  const [session, setSession] = useState<DemoOfficialSession | null>(null);
  const [pairingError, setPairingError] = useState("");
  const [pairing, setPairing] = useState(false);

  useEffect(() => {
    if (!client) return;
    let active = true;
    let timer: number | undefined;
    const refresh = () => {
      void client.getDemoSession().then((result) => {
        if (active) setSession(result);
      }).catch(() => {
        if (active) setSession(null);
      });
    };
    void client.getDemoSession(false).then((result) => {
      if (!active) return;
      setSession(result);
      if (result.enabled) {
        refresh();
        timer = window.setInterval(refresh, 3_000);
      }
    }).catch(() => {
      if (active) setSession(null);
    });
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [client]);

  const startPairing = async () => {
    if (!client || pairing) return;
    setPairing(true);
    setPairingError("");
    try {
      setSession(await client.startDemoPairing());
    } catch (error) {
      setPairingError(errorMessage(error));
    } finally {
      setPairing(false);
    }
  };

  return { session: client ? session : null, startPairing, pairing, pairingError };
}

interface VoiceProps {
  client: FetchTimeToSafetyApiClient;
  plan: EvacuationPlanResponse;
  csrf: string;
}

export function DemoVoiceAlert({ client, plan, csrf }: VoiceProps) {
  const [readiness, setReadiness] = useState<DemoVoiceReadiness | null>(null);
  const [dispatch, setDispatch] = useState<DemoVoiceDispatch | null>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);
  const { plan_id: planId, plan_revision: revision, world_state_version: worldState } = plan;

  useEffect(() => {
    let active = true;
    let timer: number;
    const fetchStatus = async () => {
      try {
        const next = await client.getDemoVoice(planId);
        if (!active) return;
        setReadiness(next);
        if (next.dispatch) setDispatch(next.dispatch);
        setError((previous) => previous === "Voice status is temporarily unavailable." ? "" : previous);
      } catch {
        if (active) {
          setReadiness(null);
          setError((previous) => previous || "Voice status is temporarily unavailable.");
        }
      } finally {
        if (active) timer = window.setTimeout(fetchStatus, 2_500);
      }
    };
    void fetchStatus();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [client, planId]);

  const send = async () => {
    if (inFlight.current || !readiness?.eligible || !readiness.message_hash || !revision || !worldState) return;
    inFlight.current = true;
    setSending(true);
    setError("");
    try {
      const result = await client.sendDemoVoice(planId, revision, worldState, readiness.message_hash, csrf);
      setDispatch(result.dispatch);
    } catch (cause) {
      setError(errorMessage(cause));
      setReadiness(null);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return (
    <section className="tts-appr-section" aria-label="Demo voice alert">
      <div className="tts-appr-section__head">
        <h3 className="tts-appr-section__title">Simulation voice alert</h3>
      </div>
      {readiness?.recipient ? (
        <p>
          {readiness.recipient.phone_masked} · {readiness.recipient.zone_id} ·{" "}
          {readiness.recipient.preferred_language === "en" ? "English" : readiness.recipient.preferred_language}
        </p>
      ) : null}
      {readiness?.message ? <p>{readiness.message}</p> : null}
      <div role="status" aria-live="polite">
        {readiness?.reason ?? "Checking voice dispatch eligibility…"}
        {dispatch ? (
          <dl className="tts-chief-kv-list">
            <div className="tts-chief-kv"><dt>Call transport</dt><dd>{dispatch.transport_status}</dd></div>
            <div className="tts-chief-kv"><dt>Acknowledgement</dt><dd>{dispatch.acknowledgement_status}</dd></div>
            {dispatch.provider_sid ? (
              <div className="tts-chief-kv"><dt>Exotel Call SID</dt><dd>{dispatch.provider_sid}</dd></div>
            ) : null}
          </dl>
        ) : null}
        {dispatch?.provider_error ? <p>{dispatch.provider_error}</p> : null}
      </div>
      {error ? <p role="alert">{error}</p> : null}
      <button
        type="button"
        className="tts-appr-btn-approve"
        disabled={!readiness?.eligible || !revision || !worldState || Boolean(dispatch) || sending}
        onClick={() => void send()}
      >
        {sending ? "Submitting call…" : "SEND VOICE ALERT"}
      </button>
      <p className="tts-appr-telephony-note">SMS disabled. Custom messages require DLT approval.</p>
    </section>
  );
}

