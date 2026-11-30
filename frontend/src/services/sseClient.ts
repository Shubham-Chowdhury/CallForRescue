import type { AgentRoleId, DivisionId } from "../types/contracts";

export type ChiefSseEventType =
  | "agent_started"
  | "agent_completed"
  | "agent_failed"
  | "tool_invoked"
  | "tool_completed"
  | "validation_failed"
  | "replanning_started"
  | "plan_awaiting_approval"
  | "plan_published"
  | "plan_invalidated";

export interface ChiefSseEvent {
  event_id: string;
  sequence: number;
  type: ChiefSseEventType;
  plan_id: string;
  agent_id?: AgentRoleId;
  division_id?: DivisionId | "CHIEF" | "INDEPENDENT_GATE" | "BRIEFING_APPROVAL";
  summary: string;
  tool_name?: string;
  calculation_ref?: string;
  timestamp: string;
}

export interface ChiefStreamCallbacks {
  onEvent: (event: ChiefSseEvent) => void;
  onResyncRequired: (reason: string) => void;
  onStatusChange?: (status: "CONNECTED" | "RECONNECTING" | "DISCONNECTED") => void;
}

/**
 * Deterministic SSE event stream reducer enforcing sequence ordering and
 * duplicate event suppression. Never infers critical plan states from gaps.
 */
export class ChiefEventStreamProcessor {
  private readonly seenIds = new Set<string>();
  private readonly buffer = new Map<number, ChiefSseEvent>();
  private lastAppliedSequence = 0;

  reset(initialSequence = 0): void {
    this.seenIds.clear();
    this.buffer.clear();
    this.lastAppliedSequence = initialSequence;
  }

  ingest(event: ChiefSseEvent): {
    orderedEvents: ChiefSseEvent[];
    gapDetected: boolean;
  } {
    if (this.seenIds.has(event.sequence + ":" + event.event_id) || this.seenIds.has(event.event_id)) {
      return { orderedEvents: [], gapDetected: false };
    }
    this.seenIds.add(event.event_id);

    if (event.sequence <= this.lastAppliedSequence) {
      return { orderedEvents: [], gapDetected: false };
    }

    this.buffer.set(event.sequence, event);
    const orderedEvents: ChiefSseEvent[] = [];
    while (this.buffer.has(this.lastAppliedSequence + 1)) {
      const nextSeq = this.lastAppliedSequence + 1;
      const nextEvt = this.buffer.get(nextSeq)!;
      this.buffer.delete(nextSeq);
      this.lastAppliedSequence = nextSeq;
      orderedEvents.push(nextEvt);
    }

    const gapDetected = this.buffer.size > 0 && event.sequence > this.lastAppliedSequence + 3;
    return { orderedEvents, gapDetected };
  }
}

/**
 * Reconnecting Server-Sent Events client for CHIEF live telemetry (`PRD-302`).
 * Triggers `onResyncRequired` on sequence gaps or reconnects so UI always fetches
 * an authoritative `/plans/{plan_id}` snapshot.
 */
export class ChiefSseSubscriber {
  private readonly url: string;
  private readonly callbacks: ChiefStreamCallbacks;
  private readonly processor = new ChiefEventStreamProcessor();
  private source: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private closed = false;

  constructor(url: string, callbacks: ChiefStreamCallbacks) {
    this.url = url;
    this.callbacks = callbacks;
  }

  connect(): void {
    if (typeof EventSource === "undefined" || this.closed) {
      this.callbacks.onStatusChange?.("DISCONNECTED");
      return;
    }

    this.source = new EventSource(this.url);
    this.source.onopen = () => {
      const wasReconnect = this.attempt > 0;
      this.attempt = 0;
      this.callbacks.onStatusChange?.("CONNECTED");
      if (wasReconnect) {
        this.callbacks.onResyncRequired("SSE connection restored; refreshing authoritative plan snapshot.");
      }
    };

    this.source.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(msg.data) as ChiefSseEvent;
        const { orderedEvents, gapDetected } = this.processor.ingest(parsed);
        for (const evt of orderedEvents) {
          this.callbacks.onEvent(evt);
        }
        if (gapDetected) {
          this.callbacks.onResyncRequired("SSE sequence gap detected; fetching authoritative snapshot.");
        }
      } catch {
        this.callbacks.onResyncRequired("Malformed SSE frame received; resyncing snapshot.");
      }
    };

    this.source.onerror = () => {
      this.source?.close();
      this.source = null;
      if (this.closed) return;
      this.callbacks.onStatusChange?.("RECONNECTING");
      this.attempt += 1;
      const delayMs = Math.min(10000, 500 * Math.pow(2, this.attempt));
      this.reconnectTimer = setTimeout(() => this.connect(), delayMs);
    };
  }

  disconnect(): void {
    this.closed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.source?.close();
    this.source = null;
    this.callbacks.onStatusChange?.("DISCONNECTED");
  }
}
