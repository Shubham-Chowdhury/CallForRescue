import type { AgentRoleId } from "../types/contracts";

export type CoordinatorExecutionState =
  | "PENDING"
  | "RUNNING"
  | "SAFETY_PENDING"
  | "COMPLETED"
  | "SAFETY_BLOCKED"
  | "FAILED"
  | "CANCELLED";

const VALID_STATES = new Set<CoordinatorExecutionState>([
  "PENDING",
  "RUNNING",
  "SAFETY_PENDING",
  "COMPLETED",
  "SAFETY_BLOCKED",
  "FAILED",
  "CANCELLED",
]);

const VALID_EVENT_TYPES = new Set<string>([
  "execution.started",
  "division.completed",
  "tool.invoked",
  "safety.verified",
  "execution.completed",
  "execution.failed",
  "plan.invalidated",
]);

/**
 * Canonical SSE `ExecutionEvent` aligned with Developer A's
 * `backend/app/chief/coordinator.py` and `docs/API_CONTRACTS.md` §2.7.
 */
export interface ChiefExecutionEvent {
  event_id: string;
  execution_id: string;
  event_type: string;
  state: CoordinatorExecutionState;
  task_id: string | null;
  agent_id: AgentRoleId | null;
  timestamp: string;
  payload: Record<string, unknown>;
  sequence?: number;
}

export type StreamIntegrityStatus =
  | "IDLE"
  | "CONNECTING"
  | "SYNCHRONIZED"
  | "PARTIAL_STREAM_RESYNC_REQUIRED"
  | "CONFLICT_DETECTED"
  | "DISCONNECTED";

export interface ChiefStreamCallbacks {
  onEvent: (event: ChiefExecutionEvent) => void;
  onPlanInvalidated?: (event: ChiefExecutionEvent) => void;
  onResyncRequired: (reason: string) => void;
  onIntegrityChange?: (status: StreamIntegrityStatus) => void;
}

export function validateChiefExecutionEvent(
  raw: unknown
): ChiefExecutionEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Partial<ChiefExecutionEvent>;
  if (
    typeof c.event_id !== "string" ||
    c.event_id.trim().length === 0 ||
    typeof c.execution_id !== "string" ||
    c.execution_id.trim().length === 0 ||
    typeof c.event_type !== "string" ||
    !VALID_EVENT_TYPES.has(c.event_type) ||
    typeof c.state !== "string" ||
    !VALID_STATES.has(c.state as CoordinatorExecutionState) ||
    typeof c.timestamp !== "string" ||
    c.timestamp.trim().length === 0 ||
    (c.payload !== undefined &&
      (typeof c.payload !== "object" || c.payload === null)) ||
    (c.sequence !== undefined &&
      (typeof c.sequence !== "number" ||
        !Number.isInteger(c.sequence) ||
        c.sequence <= 0))
  ) {
    return null;
  }
  return {
    event_id: c.event_id,
    execution_id: c.execution_id,
    event_type: c.event_type,
    state: c.state as CoordinatorExecutionState,
    task_id: typeof c.task_id === "string" ? c.task_id : null,
    agent_id: typeof c.agent_id === "string" ? (c.agent_id as AgentRoleId) : null,
    timestamp: c.timestamp,
    payload: c.payload ?? {},
    sequence: c.sequence,
  };
}

const MAX_BUFFERED_EVENTS = 200;

/**
 * Hardened SSE stream processor (`Step 5` & `Step 6`):
 * - Runtime validation against `ExecutionEvent` contract
 * - Strict `execution_id` isolation
 * - Duplicate-event suppression by `event_id`
 * - Sequence ordering, gap detection, and conflict detection (when `sequence` present)
 * - Bounded buffering
 */
export class ChiefEventStreamProcessor {
  private readonly seenEventIds = new Set<string>();
  private readonly appliedBySeq = new Map<number, ChiefExecutionEvent>();
  private readonly buffer = new Map<number, ChiefExecutionEvent>();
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
    orderedEvents: ChiefExecutionEvent[];
    gapDetected: boolean;
    conflictDetected: boolean;
    invalidPayload: boolean;
    ignoredForeignExecution: boolean;
  } {
    const event = validateChiefExecutionEvent(raw);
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

    if (event.sequence === undefined) {
      if (this.seenEventIds.has(event.event_id)) {
        return {
          orderedEvents: [],
          gapDetected: false,
          conflictDetected: false,
          invalidPayload: false,
          ignoredForeignExecution: false,
        };
      }
      this.seenEventIds.add(event.event_id);
      return {
        orderedEvents: [event],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: false,
        ignoredForeignExecution: false,
      };
    }

    const existingApplied = this.appliedBySeq.get(event.sequence);
    if (existingApplied) {
      if (existingApplied.event_id === event.event_id) {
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

    const existingBuffered = this.buffer.get(event.sequence);
    if (existingBuffered) {
      if (existingBuffered.event_id === event.event_id) {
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

    const orderedEvents: ChiefExecutionEvent[] = [];
    while (this.buffer.has(this.lastAppliedSequence + 1)) {
      const nextSeq = this.lastAppliedSequence + 1;
      const nextEvt = this.buffer.get(nextSeq)!;
      this.buffer.delete(nextSeq);
      this.lastAppliedSequence = nextSeq;
      this.appliedBySeq.set(nextSeq, nextEvt);
      orderedEvents.push(nextEvt);
    }

    return {
      orderedEvents,
      gapDetected: this.buffer.size > 0,
      conflictDetected: false,
      invalidPayload: false,
      ignoredForeignExecution: false,
    };
  }
}

/**
 * Reconnecting Server-Sent Events subscriber targeting
 * `GET /api/v1/executions/{execution_id}/events` (`docs/API_CONTRACTS.md` §2.7).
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

    this.callbacks.onIntegrityChange?.("CONNECTING");
    this.source = new EventSource(this.url);

    this.source.onopen = () => {
      const wasReconnect = this.attempt > 0;
      this.attempt = 0;
      this.callbacks.onIntegrityChange?.(
        wasReconnect ? "PARTIAL_STREAM_RESYNC_REQUIRED" : "SYNCHRONIZED"
      );
      if (wasReconnect) {
        this.callbacks.onResyncRequired(
          "SSE connection restored; fetching authoritative plan snapshot."
        );
      }
    };

    const handleIncomingFrame = (msg: MessageEvent<string>) => {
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
        this.callbacks.onResyncRequired("Invalid SSE ExecutionEvent schema.");
        return;
      }
      if (result.conflictDetected) {
        this.callbacks.onIntegrityChange?.("CONFLICT_DETECTED");
        this.callbacks.onResyncRequired(
          "Conflicting SSE sequence detected; resyncing authoritative plan."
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
        if (evt.event_type === "plan.invalidated") {
          this.callbacks.onPlanInvalidated?.(evt);
        }
        if (
          evt.event_type === "execution.completed" ||
          evt.event_type === "execution.failed" ||
          evt.event_type === "safety.verified"
        ) {
          this.callbacks.onResyncRequired(
            `Terminal or gate SSE event (${evt.event_type}) received; syncing snapshot.`
          );
        }
      }
    };

    this.source.onmessage = handleIncomingFrame;
    for (const namedType of VALID_EVENT_TYPES) {
      this.source.addEventListener(namedType, (ev) =>
        handleIncomingFrame(ev as MessageEvent<string>)
      );
    }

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
