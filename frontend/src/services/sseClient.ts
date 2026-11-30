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

const VALID_EVENT_TYPES = new Set<ChiefSseEventType>([
  "agent_started",
  "agent_completed",
  "agent_failed",
  "tool_invoked",
  "tool_completed",
  "validation_failed",
  "replanning_started",
  "plan_awaiting_approval",
  "plan_published",
  "plan_invalidated",
]);

export interface ChiefSseEvent {
  event_id: string;
  execution_id: string;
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

export type StreamIntegrityStatus =
  | "IDLE"
  | "SYNCHRONIZED"
  | "PARTIAL_STREAM_RESYNC_REQUIRED"
  | "CONFLICT_DETECTED"
  | "DISCONNECTED";

export interface ChiefStreamCallbacks {
  onEvent: (event: ChiefSseEvent) => void;
  onPlanInvalidated?: (event: ChiefSseEvent) => void;
  onResyncRequired: (reason: string) => void;
  onIntegrityChange?: (status: StreamIntegrityStatus) => void;
}

export function validateChiefSseEvent(raw: unknown): ChiefSseEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const candidate = raw as Partial<ChiefSseEvent>;
  if (
    typeof candidate.event_id !== "string" ||
    candidate.event_id.trim().length === 0 ||
    typeof candidate.execution_id !== "string" ||
    candidate.execution_id.trim().length === 0 ||
    typeof candidate.sequence !== "number" ||
    !Number.isInteger(candidate.sequence) ||
    candidate.sequence <= 0 ||
    typeof candidate.type !== "string" ||
    !VALID_EVENT_TYPES.has(candidate.type as ChiefSseEventType) ||
    typeof candidate.plan_id !== "string" ||
    candidate.plan_id.trim().length === 0 ||
    typeof candidate.summary !== "string" ||
    typeof candidate.timestamp !== "string"
  ) {
    return null;
  }
  return candidate as ChiefSseEvent;
}

const MAX_BUFFERED_EVENTS = 200;

/**
 * Hardened SSE stream processor (`Step 5`):
 * - Runtime payload validation
 * - Execution ID isolation
 * - Stable sequence ordering + duplicate suppression
 * - Missing-event gap detection + conflicting sequence detection
 * - Bounded buffering
 */
export class ChiefEventStreamProcessor {
  private readonly seenEventIds = new Set<string>();
  private readonly appliedBySeq = new Map<number, ChiefSseEvent>();
  private readonly buffer = new Map<number, ChiefSseEvent>();
  private activeExecutionId: string | null = null;
  private lastAppliedSequence = 0;

  reset(executionId: string | null = null): void {
    this.seenEventIds.clear();
    this.appliedBySeq.clear();
    this.buffer.clear();
    this.activeExecutionId = executionId;
    this.lastAppliedSequence = 0;
  }

  ingest(raw: unknown): {
    orderedEvents: ChiefSseEvent[];
    gapDetected: boolean;
    conflictDetected: boolean;
    invalidPayload: boolean;
    ignoredForeignExecution: boolean;
  } {
    const event = validateChiefSseEvent(raw);
    if (!event) {
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: true,
        ignoredForeignExecution: false,
      };
    }

    if (this.activeExecutionId === null) {
      this.activeExecutionId = event.execution_id;
    } else if (event.execution_id !== this.activeExecutionId) {
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: false,
        ignoredForeignExecution: true,
      };
    }

    const existingAtApplied = this.appliedBySeq.get(event.sequence);
    if (existingAtApplied) {
      if (existingAtApplied.event_id === event.event_id) {
        return {
          orderedEvents: [],
          gapDetected: false,
          conflictDetected: false,
          invalidPayload: false,
          ignoredForeignExecution: false,
        };
      }
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: true,
        invalidPayload: false,
        ignoredForeignExecution: false,
      };
    }

    const bufferedAtSeq = this.buffer.get(event.sequence);
    if (bufferedAtSeq) {
      if (bufferedAtSeq.event_id === event.event_id) {
        return {
          orderedEvents: [],
          gapDetected: false,
          conflictDetected: false,
          invalidPayload: false,
          ignoredForeignExecution: false,
        };
      }
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: true,
        invalidPayload: false,
        ignoredForeignExecution: false,
      };
    }

    if (this.seenEventIds.has(event.event_id)) {
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: false,
        ignoredForeignExecution: false,
      };
    }

    if (this.buffer.size >= MAX_BUFFERED_EVENTS) {
      const oldestKey = this.buffer.keys().next().value;
      if (oldestKey !== undefined) {
        this.buffer.delete(oldestKey);
      }
    }

    this.seenEventIds.add(event.event_id);
    this.buffer.set(event.sequence, event);

    const orderedEvents: ChiefSseEvent[] = [];
    while (this.buffer.has(this.lastAppliedSequence + 1)) {
      const nextSeq = this.lastAppliedSequence + 1;
      const nextEvt = this.buffer.get(nextSeq)!;
      this.buffer.delete(nextSeq);
      this.lastAppliedSequence = nextSeq;
      this.appliedBySeq.set(nextSeq, nextEvt);
      orderedEvents.push(nextEvt);
    }

    const gapDetected = this.buffer.size > 0;
    return {
      orderedEvents,
      gapDetected,
      conflictDetected: false,
      invalidPayload: false,
      ignoredForeignExecution: false,
    };
  }
}

/**
 * Reconnecting Server-Sent Events client for CHIEF live telemetry.
 */
export class ChiefSseSubscriber {
  private readonly url: string;
  private readonly callbacks: ChiefStreamCallbacks;
  private readonly processor = new ChiefEventStreamProcessor();
  private source: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private closed = false;

  constructor(
    url: string,
    executionId: string | null,
    callbacks: ChiefStreamCallbacks
  ) {
    this.url = url;
    this.callbacks = callbacks;
    this.processor.reset(executionId);
  }

  connect(): void {
    if (typeof EventSource === "undefined" || this.closed) {
      this.callbacks.onIntegrityChange?.("DISCONNECTED");
      return;
    }

    this.source = new EventSource(this.url);
    this.source.onopen = () => {
      const wasReconnect = this.attempt > 0;
      this.attempt = 0;
      this.callbacks.onIntegrityChange?.(
        wasReconnect ? "PARTIAL_STREAM_RESYNC_REQUIRED" : "SYNCHRONIZED"
      );
      if (wasReconnect) {
        this.callbacks.onResyncRequired(
          "SSE reconnected; verifying authoritative plan snapshot."
        );
      }
    };

    this.source.onmessage = (msg) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(msg.data);
      } catch {
        this.callbacks.onIntegrityChange?.("PARTIAL_STREAM_RESYNC_REQUIRED");
        this.callbacks.onResyncRequired("Malformed JSON SSE frame received.");
        return;
      }

      const result = this.processor.ingest(parsed);
      if (result.invalidPayload) {
        this.callbacks.onIntegrityChange?.("PARTIAL_STREAM_RESYNC_REQUIRED");
        this.callbacks.onResyncRequired("Invalid SSE event schema received.");
        return;
      }
      if (result.conflictDetected) {
        this.callbacks.onIntegrityChange?.("CONFLICT_DETECTED");
        this.callbacks.onResyncRequired(
          "Conflicting SSE sequence number detected; refreshing snapshot."
        );
        return;
      }
      if (result.gapDetected) {
        this.callbacks.onIntegrityChange?.("PARTIAL_STREAM_RESYNC_REQUIRED");
        this.callbacks.onResyncRequired(
          "Out-of-order/missing SSE sequence detected; resyncing snapshot."
        );
      } else if (result.orderedEvents.length > 0) {
        this.callbacks.onIntegrityChange?.("SYNCHRONIZED");
      }

      for (const evt of result.orderedEvents) {
        this.callbacks.onEvent(evt);
        if (evt.type === "plan_invalidated") {
          this.callbacks.onPlanInvalidated?.(evt);
        }
      }
    };

    this.source.onerror = () => {
      this.source?.close();
      this.source = null;
      if (this.closed) return;
      this.callbacks.onIntegrityChange?.("PARTIAL_STREAM_RESYNC_REQUIRED");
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
    this.callbacks.onIntegrityChange?.("DISCONNECTED");
  }
}
