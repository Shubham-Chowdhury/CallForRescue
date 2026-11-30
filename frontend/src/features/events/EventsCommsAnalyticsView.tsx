import {
  BarChart3,
  Bell,
  CheckCircle2,
  Globe,
  History,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Smartphone,
  Volume2,
  XCircle,
} from "lucide-react";
import { useMemo, useState } from "react";
import { Drawer } from "../../components/Drawer";
import { EmptyState } from "../../components/StatePanels";
import { LifecycleStatusBadge } from "../../components/StatusBadge";
import { VERIFIED_SYNTHETIC_BENCHMARKS } from "../../fixtures/verifiedBenchmarks";
import type { ApprovedCommunicationArtifact } from "../../offline/indexedDbStore";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type {
  EvacuationPlanResponse,
  OperationalEventRecord,
} from "../../types/contracts";

export interface EventsCommsAnalyticsViewProps {
  dataset: DistrictMapDataset | null;
  activePlan: EvacuationPlanResponse | null;
  approvedCommunications?: ApprovedCommunicationArtifact[];
  operationalEvents?: OperationalEventRecord[];
  operationalStreamMode?: "persisted_replay" | "live_stream" | "disconnected";
  lastScenarioLatencyMs?: number | null;
  onRefreshOperationalEvents?: () => void;
  isMockMode: boolean;
}

type EventFilter = "ALL" | "CRITICAL" | "COMMS";
type MobileSectionTab = "comms" | "events";

const LANGUAGE_OPTIONS = [
  { code: "en" as const, label: "English", short: "ENGLISH" },
  { code: "as" as const, label: "অসমীয়া (Assamese)", short: "ASSAMESE" },
  { code: "brx" as const, label: "बड़ो (Bodo)", short: "BODO" },
];

function classifyEventCategory(eventType: string): {
  isCritical: boolean;
  isComms: boolean;
} {
  const lower = eventType.toLowerCase();
  const isCritical =
    lower.includes("invalidat") ||
    lower.includes("block") ||
    lower.includes("closure") ||
    lower.includes("withdraw") ||
    lower.includes("reject") ||
    lower.includes("fail") ||
    lower.includes("world_state");
  const isComms =
    lower.includes("briefing") ||
    lower.includes("comm") ||
    lower.includes("approv") ||
    lower.includes("publish") ||
    lower.includes("alert");
  return { isCritical, isComms };
}

function formatEventTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toISOString().slice(11, 19) + "Z";
}

export function EventsCommsAnalyticsView({
  dataset,
  activePlan,
  approvedCommunications = [],
  operationalEvents = [],
  operationalStreamMode = "disconnected",
  lastScenarioLatencyMs = null,
  onRefreshOperationalEvents,
  isMockMode,
}: EventsCommsAnalyticsViewProps) {
  const [selectedLang, setSelectedLang] = useState<"en" | "as" | "brx">("en");
  const [eventFilter, setEventFilter] = useState<EventFilter>("ALL");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileSectionTab>("comms");

  const isWithdrawn = Boolean(activePlan?.invalidated_at);
  const isExpired = Boolean(
    activePlan?.expires_at &&
      Number.isFinite(Date.parse(activePlan.expires_at)) &&
      Date.parse(activePlan.expires_at) <= Date.now()
  );
  const isApprovedActive =
    activePlan !== null &&
    activePlan.lifecycle_status === "APPROVED_FOR_PUBLICATION" &&
    !isWithdrawn &&
    !isExpired;

  const visibleDrafts =
    isMockMode && dataset
      ? dataset.alert_drafts.filter((item) => item.language === selectedLang)
      : [];

  // Only valid, non-withdrawn, non-expired, version-bound approved artifacts may appear as current guidance
  const matchingApproved = approvedCommunications.filter(
    (art) =>
      art.language === selectedLang &&
      activePlan !== null &&
      art.plan_id === activePlan.plan_id &&
      isApprovedActive &&
      Boolean(art.approval_id)
  );

  const activeArtifact = matchingApproved[0] ?? null;

  const targetZones = useMemo(() => {
    if (!activePlan) return [];
    return activePlan.zone_tts_results.map((z) => z.zone_id);
  }, [activePlan]);

  const plannedRecipientCount = useMemo(() => {
    if (!activePlan) return null;
    return activePlan.shelter_allocations.reduce(
      (sum, a) => sum + a.assigned_population,
      0
    );
  }, [activePlan]);

  // Normalize operational events (live backend vs mock fixture)
  const normalizedEvents = useMemo(() => {
    if (!isMockMode) {
      return [...operationalEvents].reverse().map((evt) => {
        const cls = classifyEventCategory(evt.event_type);
        return {
          id: evt.event_id,
          seqLabel: `#${evt.seq}`,
          timeLabel: formatEventTime(evt.created_at),
          fullTime: evt.created_at,
          title: evt.event_type,
          subtitle: `${evt.actor_id}${evt.plan_id ? ` · ${evt.plan_id}` : ""}`,
          scenarioId: evt.scenario_id,
          isLive: evt.stream_mode === "live_stream",
          modeLabel:
            evt.stream_mode === "live_stream" ? "LIVE" : "PERSISTED",
          isCritical: cls.isCritical,
          isComms: cls.isComms,
          payload: evt.payload,
        };
      });
    }
    if (!dataset) return [];
    return dataset.events.map((evt) => ({
      id: evt.event_id,
      seqLabel: evt.event_id,
      timeLabel: formatEventTime(evt.timestamp),
      fullTime: evt.timestamp,
      title: evt.title,
      subtitle: `${evt.source} · ${evt.verification_state}`,
      scenarioId: activePlan?.scenario_id ?? "mock-scenario",
      isLive: false,
      modeLabel: "FIXTURE",
      isCritical: evt.severity === "CRITICAL" || evt.severity === "WARNING",
      isComms: evt.category === "HOUSEHOLD_ASSISTANCE",
      payload: {
        category: evt.category,
        details: evt.details,
        provenance: evt.provenance,
      } as Record<string, unknown>,
    }));
  }, [isMockMode, operationalEvents, dataset, activePlan]);

  const filteredEvents = useMemo(() => {
    return normalizedEvents.filter((evt) => {
      if (eventFilter === "CRITICAL") return evt.isCritical;
      if (eventFilter === "COMMS") return evt.isComms;
      return true;
    });
  }, [normalizedEvents, eventFilter]);

  const publicationStateLabel = isWithdrawn
    ? "WITHDRAWN"
    : isExpired
      ? "EXPIRED"
      : activeArtifact
        ? "APPROVED"
        : isMockMode && visibleDrafts.length > 0
          ? "DRAFT"
          : "UNPUBLISHED";

  const selectedLangMeta =
    LANGUAGE_OPTIONS.find((l) => l.code === selectedLang) ??
    LANGUAGE_OPTIONS[0];

  return (
    <section
      className="tts-comms-page"
      aria-label="Events and communications centre"
    >
      {/* 1. Compact Editorial Header */}
      <header className="tts-comms-header">
        <div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "0.7rem",
              flexWrap: "wrap",
            }}
          >
            <h2 className="tts-comms-header__title">
              EVENTS &amp; COMMUNICATIONS
            </h2>
            {activePlan ? (
              <LifecycleStatusBadge
                status={activePlan.lifecycle_status}
                invalidated={isWithdrawn}
              />
            ) : null}
            <span
              className={`tts-badge mono ${
                isMockMode
                  ? "tts-badge--warning"
                  : operationalEvents.length > 0
                    ? "tts-badge--info"
                    : "tts-badge--neutral"
              }`}
            >
              {isMockMode
                ? "SIMULATION DEMO EVENTS ONLY"
                : operationalEvents.length > 0
                  ? operationalStreamMode === "live_stream"
                    ? `LIVE EVENT STREAM (${operationalEvents.length})`
                    : `PERSISTED EVENT REPLAY (${operationalEvents.length})`
                  : "NO PERSISTED EVENTS RECORDED YET"}
            </span>
          </div>
          <p className="tts-comms-header__sub">
            Tactical Message Control · Version-bound guidance &amp; monotonic
            operational event feed.
          </p>
        </div>

        <div className="tts-comms-header__actions">
          <button
            type="button"
            className="tts-evac-tab"
            onClick={() => setHistoryDrawerOpen(true)}
          >
            <History size={14} aria-hidden="true" />
            Communication History ({approvedCommunications.length})
          </button>
          {!isMockMode && onRefreshOperationalEvents ? (
            <button
              type="button"
              className="tts-evac-tab"
              onClick={onRefreshOperationalEvents}
            >
              <RefreshCw size={13} aria-hidden="true" />
              Refresh Events
            </button>
          ) : null}
        </div>
      </header>

      {/* Mobile Section Switcher (Communication-first, Events on separate tab) */}
      <div
        className="tts-comms-mobile-tabs"
        role="tablist"
        aria-label="Mobile communication or events view"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "comms"}
          className={`tts-evac-tab ${
            mobileTab === "comms" ? "tts-evac-tab--active" : ""
          }`}
          onClick={() => setMobileTab("comms")}
        >
          <MessageSquare size={14} aria-hidden="true" />
          Communications
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileTab === "events"}
          className={`tts-evac-tab ${
            mobileTab === "events" ? "tts-evac-tab--active" : ""
          }`}
          onClick={() => setMobileTab("events")}
        >
          <Bell size={14} aria-hidden="true" />
          Live Event Feed ({normalizedEvents.length})
        </button>
      </div>

      {/* 2. Main 65% / 35% Workspace */}
      <div className="tts-comms-workspace">
        {/* LEFT 65% — COMMUNICATION WORKSPACE */}
        <section
          className={`tts-comms-main ${
            mobileTab === "events" ? "tts-comms-mobile-hidden" : ""
          }`}
          aria-label="Communication centre"
        >
          {/* Compact Artifact Metadata Strip */}
          <div className="tts-comms-meta-strip">
            <div className="tts-comms-meta-cell">
              <span className="tts-comms-meta-lbl">PLAN REV.</span>
              <strong className="mono">
                {activePlan
                  ? typeof activePlan.plan_revision === "number"
                    ? `Rev ${activePlan.plan_revision}`
                    : activePlan.plan_id
                  : "None"}
              </strong>
            </div>
            <div className="tts-comms-meta-cell">
              <span className="tts-comms-meta-lbl">TARGET ZONES</span>
              <strong className="mono">
                {targetZones.length > 0 ? targetZones.join(", ") : "None"}
              </strong>
            </div>
            <div className="tts-comms-meta-cell">
              <span className="tts-comms-meta-lbl">LANGUAGE</span>
              <strong>{selectedLangMeta.label}</strong>
            </div>
            <div className="tts-comms-meta-cell">
              <span className="tts-comms-meta-lbl">VALIDITY</span>
              <strong className="mono">
                {isWithdrawn
                  ? "WITHDRAWN"
                  : isExpired
                    ? "EXPIRED"
                    : activePlan?.expires_at
                      ? formatEventTime(activePlan.expires_at)
                      : "Pending"}
              </strong>
            </div>
            <div className="tts-comms-meta-cell">
              <span className="tts-comms-meta-lbl">PUBLICATION STATE</span>
              <span
                className={`tts-chief-pill ${
                  publicationStateLabel === "APPROVED"
                    ? "tts-chief-pill--green"
                    : publicationStateLabel === "WITHDRAWN" ||
                        publicationStateLabel === "EXPIRED"
                      ? "tts-chief-pill--red"
                      : "tts-chief-pill--muted"
                }`}
              >
                {publicationStateLabel}
              </span>
            </div>
          </div>

          {/* Primary Notification Preview Card */}
          {activeArtifact ? (
            <article className="tts-comms-preview tts-comms-preview--approved">
              <div className="tts-comms-preview__head">
                <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
                  <CheckCircle2
                    size={16}
                    aria-hidden="true"
                    style={{ color: "var(--tts-safe-green)" }}
                  />
                  <span className="tts-comms-preview__title">
                    APPROVED MESSAGE
                  </span>
                  <span className="tts-badge tts-badge--verified mono">
                    APPROVED ARTIFACT ({activeArtifact.approval_id})
                  </span>
                </div>
                <span className="mono tts-comms-preview__id">
                  {activeArtifact.artifact_id} · rev {activeArtifact.plan_revision}
                </span>
              </div>

              <h3 className="tts-comms-preview__headline">
                {activeArtifact.headline}
              </h3>
              <p className="tts-comms-preview__body">{activeArtifact.body}</p>
            </article>
          ) : !isMockMode || !dataset ? (
            <div
              className={`tts-comms-preview ${
                isWithdrawn || isExpired ? "tts-comms-preview--withdrawn" : ""
              }`}
            >
              <div className="tts-comms-preview__head">
                <span className="tts-comms-preview__title">
                  {isWithdrawn
                    ? "WITHDRAWN GUIDANCE — DO NOT PUBLISH"
                    : isExpired
                      ? "EXPIRED GUIDANCE — RECALCULATION REQUIRED"
                      : "NO APPROVED ARTIFACT"}
                </span>
              </div>
              <EmptyState
                title="No approved communication artifacts in integrated mode"
                description={
                  isWithdrawn && activePlan
                    ? `Plan ${activePlan.plan_id} was invalidated; previously approved briefings are withdrawn until recalculation and fresh official approval.`
                    : isExpired && activePlan
                      ? `Plan ${activePlan.plan_id} has expired and cannot be published.`
                      : activePlan
                        ? `No independently approved ${selectedLang.toUpperCase()} communication artifact is available for plan ${activePlan.plan_id} (${
                            selectedLang === "en"
                              ? "requires official approval & publication verification"
                              : "Assamese/Bodo localized public artifacts unavailable in current /api/v1"
                          }).`
                        : "Run and approve a scenario to generate version-bound public communication artifacts."
                }
              />
            </div>
          ) : visibleDrafts.length > 0 ? (
            <article className="tts-comms-preview">
              <div className="tts-comms-preview__head">
                <span className="tts-comms-preview__title">
                  DRAFT MESSAGE — NOT AUTHORIZED FOR PUBLICATION
                </span>
                <span className="mono tts-comms-preview__id">
                  {visibleDrafts[0].alert_id} · {visibleDrafts[0].language_label}
                </span>
              </div>
              <h3 className="tts-comms-preview__headline">
                {visibleDrafts[0].headline}
              </h3>
              <p className="tts-comms-preview__body">{visibleDrafts[0].body}</p>
            </article>
          ) : (
            <EmptyState
              title="No draft available for selected language"
              description="Switch language or load a scenario to inspect communication templates."
            />
          )}

          {/* Functional Language Selector */}
          <div className="tts-comms-lang-row">
            <span className="tts-comms-lang-lbl mono">
              <Globe size={13} aria-hidden="true" />
              LANGUAGE (MESSAGE VARIANTS)
            </span>
            <div className="tts-comms-lang-btns">
              {LANGUAGE_OPTIONS.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  className={`tts-evac-tab ${
                    selectedLang === lang.code ? "tts-evac-tab--active" : ""
                  }`}
                  aria-pressed={selectedLang === lang.code}
                  onClick={() => setSelectedLang(lang.code)}
                >
                  {lang.label}
                </button>
              ))}
            </div>
          </div>

          {/* Compact Future Voice Calling Workspace (Telephony Deferred) */}
          <div
            className="tts-comms-voice-card"
            role="region"
            aria-label="Future voice calling workspace"
          >
            <div className="tts-comms-voice-card__head">
              <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <PhoneCall size={15} aria-hidden="true" />
                <strong className="tts-comms-voice-card__title">
                  VOICE CALL
                </strong>
                <span className="tts-chief-pill tts-chief-pill--red">
                  TELEPHONY NOT CONFIGURED
                </span>
              </div>
              <span className="mono tts-comms-voice-card__sub">
                Prepared for mass voice notification (future integration)
              </span>
            </div>

            <div className="tts-comms-voice-grid">
              <div>
                <div className="tts-comms-meta-lbl">RECIPIENTS</div>
                <div className="mono">
                  {plannedRecipientCount !== null
                    ? `${plannedRecipientCount.toLocaleString()} planned (${targetZones.length} zones)`
                    : "N/A"}
                </div>
              </div>
              <div>
                <div className="tts-comms-meta-lbl">LANGUAGE</div>
                <div>{selectedLangMeta.label}</div>
              </div>
              <div>
                <div className="tts-comms-meta-lbl">AUDIO PREVIEW</div>
                <div>
                  {activeArtifact?.audio_url ? (
                    <audio
                      controls
                      src={activeArtifact.audio_url}
                      style={{ height: "28px", maxWidth: "180px" }}
                    />
                  ) : (
                    <span className="mono" style={{ color: "var(--tts-muted-grey)" }}>
                      <Volume2
                        size={12}
                        aria-hidden="true"
                        style={{ verticalAlign: "-2px", marginRight: "0.25rem" }}
                      />
                      Not available
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="tts-comms-meta-lbl">CALL STATUS</div>
                <div className="mono" style={{ color: "var(--tts-signal-orange)" }}>
                  TELEPHONY NOT CONFIGURED
                </div>
              </div>
              <div>
                <div className="tts-comms-meta-lbl">ACKNOWLEDGEMENT</div>
                <div className="mono" style={{ color: "var(--tts-muted-grey)" }}>
                  — Not tracked
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* RIGHT 35% — OPERATIONAL EVENT FEED + CHANNEL STATUS STRIP */}
        <aside
          className={`tts-comms-sidebar ${
            mobileTab === "comms" ? "tts-comms-mobile-hidden" : ""
          }`}
          aria-label="Emergency event centre"
        >
          <div className="tts-comms-feed-panel">
            <div className="tts-comms-feed-head">
              <div>
                <h3 className="tts-evac-panel-title">LIVE EVENT FEED</h3>
                <span className="tts-evac-panel-sub mono">
                  {isMockMode
                    ? "Fixture sample events"
                    : operationalStreamMode === "live_stream"
                      ? "Live SSE stream active"
                      : "Persisted database replay (/api/v1/events)"}
                </span>
              </div>
              <div
                className="tts-comms-filters"
                role="group"
                aria-label="Filter operational events"
              >
                {(["ALL", "CRITICAL", "COMMS"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    className={`tts-comms-filter-btn ${
                      eventFilter === f ? "tts-comms-filter-btn--active" : ""
                    }`}
                    onClick={() => setEventFilter(f)}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {filteredEvents.length === 0 ? (
              <EmptyState
                title="No matching operational events"
                description="Run a scenario, verify field reports, or adjust the event filter."
              />
            ) : (
              <div className="tts-comms-feed-list">
                {filteredEvents.map((evt) => {
                  const isExpanded = selectedEventId === evt.id;
                  return (
                    <div
                      key={evt.id}
                      className={`tts-comms-evt ${
                        isExpanded ? "tts-comms-evt--selected" : ""
                      }`}
                    >
                      <button
                        type="button"
                        className="tts-comms-evt__btn"
                        aria-expanded={isExpanded}
                        onClick={() =>
                          setSelectedEventId(isExpanded ? null : evt.id)
                        }
                      >
                        <span
                          className={`tts-comms-evt__dot ${
                            evt.isCritical
                              ? "tts-comms-evt__dot--orange"
                              : evt.isLive
                                ? "tts-comms-evt__dot--green"
                                : ""
                          }`}
                          aria-hidden="true"
                        />
                        <span className="mono tts-comms-evt__time">
                          {evt.timeLabel}
                        </span>
                        <div className="tts-comms-evt__main">
                          <strong className="mono">{evt.title}</strong>
                          <span>{evt.subtitle}</span>
                        </div>
                        <span
                          className={`tts-chief-pill ${
                            evt.isLive
                              ? "tts-chief-pill--green"
                              : "tts-chief-pill--muted"
                          }`}
                        >
                          {evt.modeLabel}
                        </span>
                      </button>

                      {isExpanded ? (
                        <div className="tts-comms-evt__details mono">
                          <div>
                            {evt.seqLabel} · {evt.scenarioId} · {evt.fullTime}
                          </div>
                          <div className="tts-comms-evt__payload">
                            {Object.entries(evt.payload).map(([k, v]) => (
                              <div key={k}>
                                <strong>{k}:</strong>{" "}
                                {typeof v === "string" ? v : JSON.stringify(v)}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. Compact Communication Channel Status Strip */}
          <div
            className="tts-comms-channels-panel"
            role="region"
            aria-label="Communication channels"
          >
            <div className="tts-comms-channels-head">
              <h3 className="tts-evac-panel-title">COMMUNICATION CHANNELS</h3>
              <span className="mono" style={{ fontSize: "0.66rem", color: "var(--tts-muted-grey)" }}>
                DELIVERY CONTROLS
              </span>
            </div>

            <div className="tts-comms-channels-grid">
              <div
                className={`tts-comms-channel ${
                  isApprovedActive ? "tts-comms-channel--active" : ""
                }`}
              >
                <Smartphone size={16} aria-hidden="true" />
                <strong>CITIZEN APP</strong>
                <span
                  className={`tts-chief-pill ${
                    isApprovedActive
                      ? "tts-chief-pill--green"
                      : "tts-chief-pill--muted"
                  }`}
                >
                  {isApprovedActive ? "ACTIVE" : "STANDBY"}
                </span>
              </div>

              <div className="tts-comms-channel">
                <PhoneCall size={16} aria-hidden="true" />
                <strong>VOICE CALL</strong>
                <span className="tts-chief-pill tts-chief-pill--red">
                  UNAVAILABLE
                </span>
              </div>

              <div className="tts-comms-channel">
                <MessageSquare size={16} aria-hidden="true" />
                <strong>SMS</strong>
                <span className="tts-chief-pill tts-chief-pill--red">
                  NOT CONFIGURED
                </span>
                <span className="sr-only">SMS Delivery Unavailable</span>
              </div>

              <div className="tts-comms-channel">
                <Bell size={16} aria-hidden="true" />
                <strong>WEB PUSH</strong>
                <span className="tts-chief-pill tts-chief-pill--red">
                  NOT CONFIGURED
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>

      {/* 4. Secondary Verified Synthetic Benchmark Analytics (preserved for C16 & Demo V3) */}
      <section
        className="tts-comms-analytics"
        aria-label="Simulation benchmark analytics"
      >
        <details className="tts-chief-acc" open>
          <summary>
            <BarChart3 size={14} aria-hidden="true" />
            <span>
              Analytics &amp; Verified Synthetic Benchmark Comparison
            </span>
            <span
              className="tts-badge tts-badge--warning mono"
              style={{ marginLeft: "0.6rem" }}
            >
              VERIFIED SYNTHETIC BENCHMARKS ONLY
            </span>
            {lastScenarioLatencyMs !== null ? (
              <span
                className="mono"
                style={{ marginLeft: "0.5rem", fontSize: "0.7rem", color: "var(--tts-safe-green)" }}
              >
                {lastScenarioLatencyMs} ms API
              </span>
            ) : null}
          </summary>
          <div className="tts-chief-acc__body">
            <div style={{ fontSize: "0.76rem", marginBottom: "0.5rem" }}>
              Standalone Engines B6 synthetic benchmarks (
              <span className="mono">data/hackathon_demo_results.json</span>).
              Livestock feasibility % (<span className="mono">N/A (HO-INT-002)</span>
              ) and real-world casualty metrics are omitted.
            </div>
            <div className="tts-table-wrap">
              <table className="tts-table">
                <thead>
                  <tr>
                    <th>Standalone Planning Strategy (B6)</th>
                    <th>Scenario Scope</th>
                    <th>Feasible Assigned / Total</th>
                    <th>Closure Violations</th>
                    <th>Hazard Violations</th>
                    <th>Capacity Violations</th>
                    <th>Livestock</th>
                    <th>Engine Latency</th>
                    <th>Safety</th>
                  </tr>
                </thead>
                <tbody>
                  {VERIFIED_SYNTHETIC_BENCHMARKS.map((row) => (
                    <tr key={row.benchmark_id}>
                      <td>
                        <strong>{row.strategy}</strong>
                      </td>
                      <td className="mono">{row.scenario_scope}</td>
                      <td className="mono">
                        {row.feasible_assigned_population.toLocaleString()} /{" "}
                        {row.total_population.toLocaleString()}
                      </td>
                      <td className="mono">{row.road_closure_violations}</td>
                      <td className="mono">{row.hazard_deadline_violations}</td>
                      <td className="mono">{row.shelter_capacity_violations}</td>
                      <td className="mono">
                        {row.livestock_feasible_pct === null
                          ? "N/A (HO-INT-002)"
                          : `${row.livestock_feasible_pct}%`}
                      </td>
                      <td className="mono">{row.measured_latency_ms}</td>
                      <td className="mono">{row.safety_verdict}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </section>

      {/* 5. Expandable Communication History Drawer */}
      <Drawer
        open={historyDrawerOpen}
        title="Communication Artifact History"
        subtitle="Version-bound approved, expired, and withdrawn briefings"
        onClose={() => setHistoryDrawerOpen(false)}
      >
        <div className="tts-stack">
          {approvedCommunications.length === 0 ? (
            <div style={{ fontSize: "0.82rem", color: "var(--tts-muted-grey)" }}>
              No communication artifacts recorded in this session yet.
            </div>
          ) : (
            approvedCommunications.map((art) => {
              const isCurrentPlan =
                activePlan !== null && art.plan_id === activePlan.plan_id;
              const artWithdrawn = isCurrentPlan && isWithdrawn;
              const artExpired =
                Boolean(art.expires_at) &&
                Date.parse(art.expires_at) <= Date.now();
              return (
                <div
                  key={art.artifact_id}
                  className="tts-callout"
                  style={{ fontSize: "0.8rem" }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: "0.5rem",
                      flexWrap: "wrap",
                    }}
                  >
                    <strong className="mono">
                      {art.artifact_id} · Rev {art.plan_revision} (
                      {art.language_label})
                    </strong>
                    <span
                      className={`tts-chief-pill ${
                        artWithdrawn || artExpired
                          ? "tts-chief-pill--red"
                          : "tts-chief-pill--green"
                      }`}
                    >
                      {artWithdrawn ? (
                        <>
                          <XCircle size={11} aria-hidden="true" /> WITHDRAWN
                        </>
                      ) : artExpired ? (
                        "EXPIRED"
                      ) : (
                        "APPROVED"
                      )}
                    </span>
                  </div>
                  <div style={{ marginTop: "0.3rem", color: "var(--tts-warm-white)" }}>
                    {artWithdrawn
                      ? "Withdrawn due to world-state invalidation (content withheld)."
                      : art.headline}
                  </div>
                  <div className="mono" style={{ fontSize: "0.7rem", color: "var(--tts-muted-grey)", marginTop: "0.25rem" }}>
                    Plan: {art.plan_id} · Approval: {art.approval_id}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </Drawer>
    </section>
  );
}
