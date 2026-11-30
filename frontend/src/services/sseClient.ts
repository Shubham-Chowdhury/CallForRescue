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
  "execution.completed",
  "execution.failed",
  "execution.cancelled",
  "task.started",
  "task.completed",
  "task.failed",
  "division.completed",
  "tool.invoked",
  "safety.started",
  "safety.verified",
  "plan.invalidated",
]);

/**
 * Canonical SSE `ExecutionEvent` aligned with `integrate/phase-a4`:
 * `id: <seq>\nevent: <event_type>\ndata: {"sequence": seq, ...}\n\n`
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
  | "LIVE_STREAM"
  | "REPLAY_OF_COMPLETED_EXECUTION"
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
  raw: unknown,
  lastEventId?: string
): ChiefExecutionEvent | null {
  if (typeof raw !== "object" || raw === null) return null;
  const c = raw as Partial<ChiefExecutionEvent>;

  let resolvedSeq = c.sequence;
  if (
    resolvedSeq === undefined &&
    typeof lastEventId === "string" &&
    /^\d+$/.test(lastEventId.trim())
  ) {
    const parsedId = Number.parseInt(lastEventId.trim(), 10);
    if (parsedId > 0) {
      resolvedSeq = parsedId;
    }
  }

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
    (resolvedSeq !== undefined &&
      (typeof resolvedSeq !== "number" ||
        !Number.isInteger(resolvedSeq) ||
        resolvedSeq <= 0))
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
    sequence: resolvedSeq,
  };
}

const MAX_BUFFERED_EVENTS = 200;

/**
 * Hardened SSE stream processor (`TASK 4`):
 * - Supports sequence via JSON `sequence` OR `MessageEvent.lastEventId`
 * - Enforces `execution_id` isolation
 * - Suppresses duplicate `event_id` and duplicate sequences on replay
 * - Detects missing sequences (`gapDetected`) and conflicting sequences (`conflictDetected`)
 * - Distinguishes replay of completed executions from active live streaming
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

  getLastAppliedSequence(): number {
    return this.lastAppliedSequence;
  }

  ingest(
    raw: unknown,
    lastEventId?: string
  ): {
    orderedEvents: ChiefExecutionEvent[];
    gapDetected: boolean;
    conflictDetected: boolean;
    invalidPayload: boolean;
    ignoredForeignExecution: boolean;
    completedObserved: boolean;
  } {
    const event = validateChiefExecutionEvent(raw, lastEventId);
    if (!event) {
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: true,
        ignoredForeignExecution: false,
        completedObserved: false,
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
        completedObserved: false,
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
          completedObserved: false,
        };
      }
      this.seenEventIds.add(event.event_id);
      return {
        orderedEvents: [event],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: false,
        ignoredForeignExecution: false,
        completedObserved:
          event.event_type === "execution.completed" ||
          event.event_type === "execution.failed",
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
          completedObserved: false,
        };
      }
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: true,
        invalidPayload: false,
        ignoredForeignExecution: false,
        completedObserved: false,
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
          completedObserved: false,
        };
      }
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: true,
        invalidPayload: false,
        ignoredForeignExecution: false,
        completedObserved: false,
      };
    }

    if (this.seenEventIds.has(event.event_id)) {
      return {
        orderedEvents: [],
        gapDetected: false,
        conflictDetected: false,
        invalidPayload: false,
        ignoredForeignExecution: false,
        completedObserved: false,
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

    const completedObserved = orderedEvents.some(
      (evt) =>
        evt.event_type === "execution.completed" ||
        evt.event_type === "execution.failed"
    );

    return {
      orderedEvents,
      gapDetected: this.buffer.size > 0,
      conflictDetected: false,
      invalidPayload: false,
      ignoredForeignExecution: false,
      completedObserved,
    };
  }
}

/**
 * Reconnecting Server-Sent Events subscriber targeting
 * `GET /api/v1/executions/{execution_id}/events` with `after_sequence` replay support.
 */
export class ChiefSseSubscriber {
  private readonly baseUrl: string;
  private readonly callbacks: ChiefStreamCallbacks;
  private readonly processor = new ChiefEventStreamProcessor();
  private source: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private attempt = 0;
  private closed = false;
  private completedReceived = false;

  constructor(
    baseUrl: string,
    executionId: string | null,
    callbacks: ChiefStreamCallbacks
  ) {
    this.baseUrl = baseUrl;
    this.callbacks = callbacks;
    this.processor.reset(executionId);
  }

  private buildStreamUrl(): string {
    const seq = this.processor.getLastAppliedSequence();
    if (seq <= 0) return this.baseUrl;
    const sep = this.baseUrl.includes("?") ? "&" : "?";
    return `${this.baseUrl}${sep}after_sequence=${seq}`;
  }

  connect(): void {
    if (typeof EventSource === "undefined" || this.closed || this.completedReceived) {
      if (!this.completedReceived) {
        this.callbacks.onIntegrityChange?.("DISCONNECTED");
      }
      return;
    }

    this.callbacks.onIntegrityChange?.("CONNECTING");
    this.source = new EventSource(this.buildStreamUrl());

    this.source.onopen = () => {
      const wasReconnect = this.attempt > 0;
      this.attempt = 0;
      this.callbacks.onIntegrityChange?.(
        wasReconnect ? "PARTIAL_STREAM_RESYNC_REQUIRED" : "LIVE_STREAM"
      );
      if (wasReconnect) {
        this.callbacks.onResyncRequired(
          "SSE connection restored; verifying authoritative plan snapshot."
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

      const result = this.processor.ingest(parsed, msg.lastEventId);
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
            `SSE event (${evt.event_type}) received; syncing authoritative snapshot.`
          );
        }
      }

      if (result.completedObserved) {
        this.completedReceived = true;
        this.callbacks.onIntegrityChange?.("REPLAY_OF_COMPLETED_EXECUTION");
        this.source?.close();
        this.source = null;
        return;
      }

      if (result.gapDetected) {
        this.callbacks.onIntegrityChange?.("PARTIAL_STREAM_RESYNC_REQUIRED");
        this.callbacks.onResyncRequired(
          "Out-of-order/missing SSE sequence detected; resyncing snapshot."
        );
      } else if (result.orderedEvents.length > 0) {
        this.callbacks.onIntegrityChange?.("LIVE_STREAM");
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
      if (this.closed || this.completedReceived) return;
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
    if (!this.completedReceived) {
      this.callbacks.onIntegrityChange?.("DISCONNECTED");
    }
  }
}
