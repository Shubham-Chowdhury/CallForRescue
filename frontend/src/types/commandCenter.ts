import type { ZoneEvacuationStatus } from "./contracts";

export type InformationProvenance =
  | "observed"
  | "predicted"
  | "simulated"
  | "unknown";

export type LonLat = [number, number];

export interface VillageZoneGeometry {
  zone_id: string;
  name: string;
  village_name: string;
  provenance: InformationProvenance;
  polygon: LonLat[];
  centroid: LonLat;
  estimated_households: number;
}

export interface RiverPathGeometry {
  river_id: string;
  name: string;
  provenance: InformationProvenance;
  coordinates: LonLat[];
}

export interface FloodRiskPolygon {
  risk_id: string;
  zone_id: string;
  label: string;
  onset_minute: number;
  severity: "LOW" | "MODERATE" | "HIGH" | "EXTREME";
  provenance: InformationProvenance;
  polygon: LonLat[];
}

export interface RoadSegmentGeometry {
  segment_id: string;
  name: string;
  from_label: string;
  to_label: string;
  status: "OPEN" | "CONGESTED" | "RESTRICTED" | "CLOSED" | "FLOODED";
  provenance: InformationProvenance;
  coordinates: LonLat[];
}

export interface HouseholdRegistryEntry {
  household_id: string;
  zone_id: string;
  village_name: string;
  head_alias: string;
  member_count: number;
  assistance_requirements: string[];
  livestock_count: number;
  coordinates: LonLat;
  provenance: InformationProvenance;
}

export interface ShelterDirectoryEntry {
  shelter_id: string;
  name: string;
  shelter_kind: "HUMAN" | "LIVESTOCK";
  zone_id: string;
  coordinates: LonLat;
  total_capacity: number;
  occupied_capacity: number;
  reserved_capacity: number;
  accessibility_features: string[];
  has_medical_support: boolean;
  has_backup_power: boolean;
  operational_status: "OPEN" | "LIMITED" | "FULL" | "CLOSED";
  environmental_exposure: "LOW" | "MODERATE" | "HIGH";
  provenance: InformationProvenance;
}

export interface LivestockGroupEntry {
  group_id: string;
  zone_id: string;
  animal_type: "CATTLE" | "GOAT" | "POULTRY" | "BUFFALO";
  quantity: number;
  assigned_shelter_id: string | null;
  compatible_route_id: string | null;
  transport_required: string;
  fodder_status: "ADEQUATE" | "LOW" | "CRITICAL" | "UNKNOWN";
  water_status: "ADEQUATE" | "LOW" | "CRITICAL" | "UNKNOWN";
  conflict_note: string | null;
  provenance: InformationProvenance;
}

export interface EmergencyEventEntry {
  event_id: string;
  category:
    | "FLOOD_FORECAST"
    | "ROAD_CLOSURE"
    | "SHELTER_CAPACITY"
    | "HOUSEHOLD_ASSISTANCE"
    | "LIVESTOCK_SHELTER"
    | "MISSING_DATA";
  title: string;
  source: string;
  verification_state: "VERIFIED" | "PENDING_VERIFICATION" | "UNCONFIRMED";
  severity: "INFO" | "WARNING" | "CRITICAL";
  timestamp: string;
  details: string;
  provenance: InformationProvenance;
}

export interface FieldIncidentMarker {
  incident_id: string;
  title: string;
  category: "ROAD_CLOSURE" | "DAMAGE" | "ASSISTANCE" | "LIVESTOCK";
  verification_state: "VERIFIED" | "PENDING_VERIFICATION";
  coordinates: LonLat;
  reported_at: string;
  provenance: InformationProvenance;
}

export interface CommunicationAlertDraft {
  alert_id: string;
  target_zones: string[];
  language: "en" | "as" | "brx";
  language_label: string;
  status: "DRAFT" | "APPROVED_FOR_PUBLICATION" | "EXPIRED";
  headline: string;
  body: string;
  voice_available: boolean;
  expires_at: string;
  delivery_status: string;
}

export interface BenchmarkComparisonRow {
  strategy: string;
  feasible_households_pct: number;
  arrival_before_closure_pct: number;
  shelter_overflow_count: number;
  unassigned_households: number;
  livestock_feasible_pct: number | null;
  replanning_latency_ms: number;
  agent_duration_ms: number | null;
  safety_failures: number;
}

export interface CriticalInfrastructureMarker {
  infra_id: string;
  name: string;
  facility_type: "HOSPITAL" | "SUBSTATION" | "SCHOOL" | "WATER_PUMP";
  zone_id: string;
  coordinates: LonLat;
  provenance: InformationProvenance;
}

export interface DistrictMapDataset {
  dataset_id: string;
  provenance_notice: string;
  is_synthetic_fixture: true;
  district_boundary: LonLat[];
  zones: VillageZoneGeometry[];
  rivers: RiverPathGeometry[];
  flood_risks: FloodRiskPolygon[];
  road_segments: RoadSegmentGeometry[];
  households: HouseholdRegistryEntry[];
  shelters: ShelterDirectoryEntry[];
  critical_infrastructure: CriticalInfrastructureMarker[];
  livestock_groups: LivestockGroupEntry[];
  events: EmergencyEventEntry[];
  field_incidents: FieldIncidentMarker[];
  alert_drafts: CommunicationAlertDraft[];
  benchmarks: BenchmarkComparisonRow[];
}

export type MapLayerId =
  | "district_boundary"
  | "village_boundaries"
  | "flood_risks"
  | "households"
  | "human_shelters"
  | "livestock_shelters"
  | "road_network"
  | "road_closures"
  | "primary_routes"
  | "fallback_routes"
  | "critical_infrastructure"
  | "field_incidents";

export interface DerivedHouseholdPlanRow {
  household: HouseholdRegistryEntry;
  assigned_shelter_id: string | null;
  route_id: string | null;
  route_feasible: boolean | null;
  estimated_travel_minutes: number | null;
  preparation_margin_minutes: number | null;
  evacuation_status: ZoneEvacuationStatus | "UNKNOWN";
  plan_state_label:
    | "APPROVED"
    | "PENDING_APPROVAL"
    | "BLOCKED"
    | "INFEASIBLE"
    | "EXPIRED"
    | "UNKNOWN";
  calculation_ref: string | null;
}
