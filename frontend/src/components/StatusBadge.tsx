import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  PlanLifecycleStatus,
  ZoneEvacuationStatus,
} from "../types/contracts";

type BadgeTone = "critical" | "warning" | "verified" | "info" | "neutral";

interface BadgeSpec {
  tone: BadgeTone;
  label: string;
  icon: "check" | "warn" | "critical" | "clock" | "shield-ok" | "shield-block";
}

const LIFECYCLE_MAP: Record<PlanLifecycleStatus, BadgeSpec> = {
  DRAFT: { tone: "neutral", label: "DRAFT", icon: "clock" },
  ENGINE_COMPUTED: { tone: "info", label: "ENGINE COMPUTED", icon: "clock" },
  SAFETY_CHECK_PASSED: {
    tone: "verified",
    label: "SAFETY CHECK PASSED",
    icon: "shield-ok",
  },
  SAFETY_CHECK_BLOCKED: {
    tone: "critical",
    label: "SAFETY CHECK BLOCKED",
    icon: "shield-block",
  },
  PENDING_OFFICIAL_APPROVAL: {
    tone: "warning",
    label: "PENDING OFFICIAL APPROVAL",
    icon: "clock",
  },
  APPROVED_FOR_PUBLICATION: {
    tone: "verified",
    label: "APPROVED FOR PUBLICATION",
    icon: "check",
  },
  REJECTED_BY_OFFICIAL: {
    tone: "critical",
    label: "REJECTED BY OFFICIAL",
    icon: "critical",
  },
};

const ZONE_STATUS_MAP: Record<ZoneEvacuationStatus, BadgeSpec> = {
  SAFE_MARGIN: { tone: "verified", label: "SAFE MARGIN", icon: "check" },
  TIGHT_MARGIN: { tone: "warning", label: "TIGHT MARGIN", icon: "warn" },
  CRITICAL_DEFICIT: {
    tone: "critical",
    label: "CRITICAL DEFICIT",
    icon: "critical",
  },
  SHELTER_IN_PLACE_REQUIRED: {
    tone: "critical",
    label: "SHELTER IN PLACE REQUIRED",
    icon: "shield-block",
  },
};

function renderIcon(icon: BadgeSpec["icon"]) {
  switch (icon) {
    case "check":
      return <CheckCircle2 size={13} aria-hidden="true" />;
    case "warn":
      return <AlertTriangle size={13} aria-hidden="true" />;
    case "critical":
      return <AlertCircle size={13} aria-hidden="true" />;
    case "clock":
      return <Clock size={13} aria-hidden="true" />;
    case "shield-ok":
      return <ShieldCheck size={13} aria-hidden="true" />;
    case "shield-block":
      return <ShieldAlert size={13} aria-hidden="true" />;
  }
}

export function LifecycleStatusBadge({
  status,
  invalidated = false,
}: {
  status: PlanLifecycleStatus;
  invalidated?: boolean;
}) {
  if (invalidated) {
    return (
      <span
        className="tts-badge tts-badge--critical"
        aria-label="Plan lifecycle status: WITHDRAWN (Invalidated)"
      >
        {renderIcon("shield-block")}
        <span>WITHDRAWN</span>
      </span>
    );
  }
  const spec = LIFECYCLE_MAP[status];
  return (
    <span
      className={`tts-badge tts-badge--${spec.tone}`}
      aria-label={`Plan lifecycle status: ${spec.label}`}
    >
      {renderIcon(spec.icon)}
      <span>{spec.label}</span>
    </span>
  );
}

export function ZoneStatusBadge({
  status,
}: {
  status: ZoneEvacuationStatus;
}) {
  const spec = ZONE_STATUS_MAP[status];
  return (
    <span
      className={`tts-badge tts-badge--${spec.tone}`}
      aria-label={`Zone evacuation status: ${spec.label}`}
    >
      {renderIcon(spec.icon)}
      <span>{spec.label}</span>
    </span>
  );
}
