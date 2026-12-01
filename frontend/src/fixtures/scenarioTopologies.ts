import type { LonLat } from "../types/commandCenter";
import { brahmaputraFloodTopology } from "./brahmaputraFloodTopology";
import coastalCycloneDemoV3Geo from "./coastalCycloneDemoV3Geo.json";

export interface ContextGeoFeature {
  type: "Feature";
  geometry: {
    type: "Point" | "LineString" | "Polygon";
    coordinates: unknown;
  };
  properties: Record<string, string | number | boolean | null>;
}

export interface ContextGeoFeatureCollection {
  type: "FeatureCollection";
  features: ContextGeoFeature[];
}

const DEMO_V3_RAW_FEATURES =
  coastalCycloneDemoV3Geo.features as unknown as ContextGeoFeature[];

function extractDemoV3SegmentCoords(segmentId: string): LonLat[] {
  const match = DEMO_V3_RAW_FEATURES.find(
    (f) =>
      f.properties.layer === "operational_road" &&
      f.properties.segment_id === segmentId &&
      f.geometry.type === "LineString"
  );
  return match ? (match.geometry.coordinates as LonLat[]) : [];
}

const DEMO_V3_ZONE_TERRITORIES: Record<string, LonLat[][]> = {};
for (const f of DEMO_V3_RAW_FEATURES) {
  if (
    f.properties.layer === "zone_territory" &&
    typeof f.properties.zone_id === "string" &&
    f.geometry.type === "Polygon"
  ) {
    DEMO_V3_ZONE_TERRITORIES[f.properties.zone_id] =
      f.geometry.coordinates as LonLat[][];
  }
}

const CONTEXT_LAYER_NAMES = new Set([
  "terrain_contour",
  "river_geometry",
  "settlement_boundary",
  "contextual_road",
]);

const DEMO_V3_CONTEXT_GEOJSON: ContextGeoFeatureCollection = {
  type: "FeatureCollection",
  features: DEMO_V3_RAW_FEATURES.filter(
    (f) =>
      typeof f.properties.layer === "string" &&
      CONTEXT_LAYER_NAMES.has(f.properties.layer)
  ),
};

export interface ScenarioNodeCoordinate {
  node_id: string;
  node_type: "zone" | "junction" | "shelter";
  location: { lat: number; lon: number };
  is_synthetic: true;
}

export interface ScenarioSegmentGeometry {
  segment_id: string;
  from_node: string;
  to_node: string;
  coordinates_lon_lat: LonLat[];
  is_synthetic: true;
}

export interface ScenarioHazardHorizonSpec {
  zone_id: string;
  projected_arrival_minutes: number;
  severity_index: number;
  peak_metric_label: string;
  center: { lat: number; lon: number };
  impact_radius_km: number;
  visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON";
  validated_inundation_model: false;
}

export interface ScenarioZoneNode {
  zone_id: string;
  name: string;
  centroid: LonLat;
  population: number;
}

export interface ScenarioShelterNode {
  shelter_id: string;
  name: string;
  node_id: string;
  coordinates: LonLat;
  total_capacity: number;
  available_capacity: number;
  has_medical_support: boolean;
  has_backup_power: boolean;
}

export interface ScenarioRoadSegmentEdge {
  segment_id: string;
  from_node: string;
  to_node: string;
  status: "OPEN" | "CONGESTED" | "CLOSED" | "FLOODED" | "RESTRICTED";
  exact_coordinates: LonLat[];
  is_synthetic: true;
}

export interface ScenarioTopologyOverlay {
  scenario_id: string;
  region_name: string;
  data_provenance: "SYNTHETIC_GEOSPATIAL_TOPOLOGY";
  is_synthetic: true;
  disclaimer: string;
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
  };
  nodes: ScenarioNodeCoordinate[];
  zones: ScenarioZoneNode[];
  shelters: ScenarioShelterNode[];
  road_segments: ScenarioRoadSegmentEdge[];
  hazard_timeline: ScenarioHazardHorizonSpec[];
  zone_territories?: Record<string, LonLat[][]>;
  context_geojson?: ContextGeoFeatureCollection;
  total_geojson_feature_count?: number;
}

const SYNTHETIC_OVERLAY_DISCLAIMER =
  "Synthetic coordinates, intermediate junction positions, road LineStrings, and simulated zone-impact horizons (`validated_inundation_model: false`) for prototype visualization only; not verified real-world roads or validated hydrological flood inundation predictions.";

/**
 * Exact synthetic geospatial overlays aligned 1:1 with Developer B's
 * `data/geospatial/coastal-cyclone-hist-01-geo.json` and
 * `data/geospatial/flash-flood-sim-02-geo.json` (`origin/dev/engines` `579a33d`).
 * Strictly returned only when `scenario_id` matches a verified overlay ID.
 */
const SCENARIO_TOPOLOGIES: Record<string, ScenarioTopologyOverlay> = {
  [brahmaputraFloodTopology.scenario_id]: brahmaputraFloodTopology,
  "coastal-cyclone-hist-01": {
    scenario_id: "coastal-cyclone-hist-01",
    region_name: "Subansiri Coastal Basin",
    data_provenance: "SYNTHETIC_GEOSPATIAL_TOPOLOGY",
    is_synthetic: true,
    disclaimer: SYNTHETIC_OVERLAY_DISCLAIMER,
    bounds: {
      minLon: 94.88,
      maxLon: 95.04,
      minLat: 27.46,
      maxLat: 27.62,
    },
    nodes: [
      {
        node_id: "ZONE-COASTAL-01",
        node_type: "zone",
        location: { lat: 27.48, lon: 94.9 },
        is_synthetic: true,
      },
      {
        node_id: "ZONE-INLAND-02",
        node_type: "zone",
        location: { lat: 27.52, lon: 94.95 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-JCT-1",
        node_type: "junction",
        location: { lat: 27.54, lon: 94.96 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-SHLT-1",
        node_type: "shelter",
        location: { lat: 27.6, lon: 95.02 },
        is_synthetic: true,
      },
    ],
    zones: [
      {
        zone_id: "ZONE-COASTAL-01",
        name: "Coastal Estuary Flats",
        centroid: [94.9, 27.48],
        population: 4500,
      },
      {
        zone_id: "ZONE-INLAND-02",
        name: "Lower Embankment Village",
        centroid: [94.95, 27.52],
        population: 6200,
      },
    ],
    shelters: [
      {
        shelter_id: "SHLT-HIGH-GROUND-01",
        name: "Subansiri High Ground Multipurpose Shelter",
        node_id: "NODE-SHLT-1",
        coordinates: [95.02, 27.6],
        total_capacity: 14000,
        available_capacity: 13000,
        has_medical_support: true,
        has_backup_power: true,
      },
    ],
    road_segments: [
      {
        segment_id: "SEG-COASTAL-LINK-1",
        from_node: "ZONE-COASTAL-01",
        to_node: "NODE-JCT-1",
        status: "OPEN",
        exact_coordinates: [
          [94.9, 27.48],
          [94.93, 27.51],
          [94.96, 27.54],
        ],
        is_synthetic: true,
      },
      {
        segment_id: "SEG-MAIN-HIGHWAY-2",
        from_node: "NODE-JCT-1",
        to_node: "NODE-SHLT-1",
        status: "OPEN",
        exact_coordinates: [
          [94.96, 27.54],
          [94.99, 27.57],
          [95.02, 27.6],
        ],
        is_synthetic: true,
      },
      {
        segment_id: "SEG-LOWER-CAUSEWAY-3",
        from_node: "ZONE-INLAND-02",
        to_node: "NODE-JCT-1",
        status: "CONGESTED",
        exact_coordinates: [
          [94.95, 27.52],
          [94.955, 27.53],
          [94.96, 27.54],
        ],
        is_synthetic: true,
      },
      {
        segment_id: "SEG-DIRECT-ESCAPE-4",
        from_node: "ZONE-INLAND-02",
        to_node: "NODE-SHLT-1",
        status: "OPEN",
        exact_coordinates: [
          [94.95, 27.52],
          [94.985, 27.56],
          [95.02, 27.6],
        ],
        is_synthetic: true,
      },
    ],
    hazard_timeline: [
      {
        zone_id: "ZONE-COASTAL-01",
        projected_arrival_minutes: 200.0,
        severity_index: 0.85,
        peak_metric_label: "Wind Speed",
        center: { lat: 27.48, lon: 94.9 },
        impact_radius_km: 4.5,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
      {
        zone_id: "ZONE-INLAND-02",
        projected_arrival_minutes: 260.0,
        severity_index: 0.65,
        peak_metric_label: "Wind Speed",
        center: { lat: 27.52, lon: 94.95 },
        impact_radius_km: 3.5,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
    ],
  },
  "flash-flood-sim-02": {
    scenario_id: "flash-flood-sim-02",
    region_name: "Brahmaputra Sector 4",
    data_provenance: "SYNTHETIC_GEOSPATIAL_TOPOLOGY",
    is_synthetic: true,
    disclaimer: SYNTHETIC_OVERLAY_DISCLAIMER,
    bounds: {
      minLon: 91.71,
      maxLon: 91.82,
      minLat: 26.12,
      maxLat: 26.24,
    },
    nodes: [
      {
        node_id: "ZONE-NORTH-SECTOR-A",
        node_type: "zone",
        location: { lat: 26.18, lon: 91.73 },
        is_synthetic: true,
      },
      {
        node_id: "ZONE-SOUTH-ISLAND-B",
        node_type: "zone",
        location: { lat: 26.14, lon: 91.76 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-JCT-CENTRAL",
        node_type: "junction",
        location: { lat: 26.19, lon: 91.77 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-SHELTER-NORTH",
        node_type: "shelter",
        location: { lat: 26.22, lon: 91.8 },
        is_synthetic: true,
      },
    ],
    zones: [
      {
        zone_id: "ZONE-NORTH-SECTOR-A",
        name: "North Flood Sector A",
        centroid: [91.73, 26.18],
        population: 5200,
      },
      {
        zone_id: "ZONE-SOUTH-ISLAND-B",
        name: "South Riverbank Island",
        centroid: [91.76, 26.14],
        population: 3100,
      },
    ],
    shelters: [
      {
        shelter_id: "SHLT-HIGHLAND-NORTH-01",
        name: "Brahmaputra Northern Relief Shelter",
        node_id: "NODE-SHELTER-NORTH",
        coordinates: [91.8, 26.22],
        total_capacity: 9000,
        available_capacity: 8500,
        has_medical_support: true,
        has_backup_power: false,
      },
    ],
    road_segments: [
      {
        segment_id: "SEG-EMBANKMENT-ACCESS-1",
        from_node: "ZONE-NORTH-SECTOR-A",
        to_node: "NODE-JCT-CENTRAL",
        status: "OPEN",
        exact_coordinates: [
          [91.73, 26.18],
          [91.75, 26.185],
          [91.77, 26.19],
        ],
        is_synthetic: true,
      },
      {
        segment_id: "SEG-ISLAND-BRIDGE-2",
        from_node: "ZONE-SOUTH-ISLAND-B",
        to_node: "NODE-JCT-CENTRAL",
        status: "FLOODED",
        exact_coordinates: [
          [91.76, 26.14],
          [91.765, 26.165],
          [91.77, 26.19],
        ],
        is_synthetic: true,
      },
      {
        segment_id: "SEG-HIGHWAY-ESCAPE-3",
        from_node: "NODE-JCT-CENTRAL",
        to_node: "NODE-SHELTER-NORTH",
        status: "OPEN",
        exact_coordinates: [
          [91.77, 26.19],
          [91.785, 26.205],
          [91.8, 26.22],
        ],
        is_synthetic: true,
      },
    ],
    hazard_timeline: [
      {
        zone_id: "ZONE-NORTH-SECTOR-A",
        projected_arrival_minutes: 200.0,
        severity_index: 0.7,
        peak_metric_label: "Flood Depth",
        center: { lat: 26.18, lon: 91.73 },
        impact_radius_km: 3.0,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
      {
        zone_id: "ZONE-SOUTH-ISLAND-B",
        projected_arrival_minutes: 90.0,
        severity_index: 0.92,
        peak_metric_label: "Flood Depth",
        center: { lat: 26.14, lon: 91.76 },
        impact_radius_km: 2.5,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
    ],
  },
  "coastal-cyclone-demo-v3": {
    scenario_id: "coastal-cyclone-demo-v3",
    region_name: "Upper Assam Riverine Corridor (Synthetic Demo)",
    data_provenance: "SYNTHETIC_GEOSPATIAL_TOPOLOGY",
    is_synthetic: true,
    disclaimer:
      "Synthetic coordinates, junction positions, road LineStrings, and zone-impact horizons (`validated_inundation_model: false`) from origin/dev/engines (ae3e473) for prototype hackathon demonstration only; not verified real-world roads or hydrological flood inundation predictions.",
    bounds: {
      minLon: 94.86,
      maxLon: 95.04,
      minLat: 27.44,
      maxLat: 27.62,
    },
    nodes: [
      {
        node_id: "ZONE-COASTAL-01",
        node_type: "zone",
        location: { lat: 27.48, lon: 94.9 },
        is_synthetic: true,
      },
      {
        node_id: "ZONE-INLAND-02",
        node_type: "zone",
        location: { lat: 27.52, lon: 94.95 },
        is_synthetic: true,
      },
      {
        node_id: "ZONE-ESTUARY-03",
        node_type: "zone",
        location: { lat: 27.46, lon: 94.98 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-JCT-1",
        node_type: "junction",
        location: { lat: 27.54, lon: 94.96 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-SHLT-1",
        node_type: "shelter",
        location: { lat: 27.6, lon: 95.02 },
        is_synthetic: true,
      },
      {
        node_id: "NODE-SHLT-2",
        node_type: "shelter",
        location: { lat: 27.58, lon: 94.88 },
        is_synthetic: true,
      },
    ],
    zones: [
      {
        zone_id: "ZONE-COASTAL-01",
        name: "Outer Coastal Ward",
        centroid: [94.9, 27.48],
        population: 4500,
      },
      {
        zone_id: "ZONE-INLAND-02",
        name: "Inland Riverine Town",
        centroid: [94.95, 27.52],
        population: 6200,
      },
      {
        zone_id: "ZONE-ESTUARY-03",
        name: "Low Estuary Island",
        centroid: [94.98, 27.46],
        population: 1800,
      },
    ],
    shelters: [
      {
        shelter_id: "SHLT-HIGH-GROUND-01",
        node_id: "NODE-SHLT-1",
        name: "Dibrugarh High-Ground Relief Complex",
        coordinates: [95.02, 27.6],
        total_capacity: 10000,
        available_capacity: 8000,
        has_medical_support: true,
        has_backup_power: true,
      },
      {
        shelter_id: "SHLT-UNIVERSITY-HUB-02",
        node_id: "NODE-SHLT-2",
        name: "Upper Assam University Shelter Hub",
        coordinates: [94.88, 27.58],
        total_capacity: 5000,
        available_capacity: 4500,
        has_medical_support: true,
        has_backup_power: false,
      },
    ],
    road_segments: [
      {
        segment_id: "SEG-COASTAL-LINK-1",
        from_node: "ZONE-COASTAL-01",
        to_node: "NODE-JCT-1",
        status: "OPEN",
        exact_coordinates: extractDemoV3SegmentCoords("SEG-COASTAL-LINK-1"),
        is_synthetic: true,
      },
      {
        segment_id: "SEG-MAIN-HIGHWAY-2",
        from_node: "NODE-JCT-1",
        to_node: "NODE-SHLT-1",
        status: "OPEN",
        exact_coordinates: extractDemoV3SegmentCoords("SEG-MAIN-HIGHWAY-2"),
        is_synthetic: true,
      },
      {
        segment_id: "SEG-WEST-BYPASS-6",
        from_node: "NODE-JCT-1",
        to_node: "NODE-SHLT-2",
        status: "OPEN",
        exact_coordinates: extractDemoV3SegmentCoords("SEG-WEST-BYPASS-6"),
        is_synthetic: true,
      },
      {
        segment_id: "SEG-LOWER-CAUSEWAY-3",
        from_node: "ZONE-INLAND-02",
        to_node: "NODE-JCT-1",
        status: "CONGESTED",
        exact_coordinates: extractDemoV3SegmentCoords("SEG-LOWER-CAUSEWAY-3"),
        is_synthetic: true,
      },
      {
        segment_id: "SEG-DIRECT-ESCAPE-4",
        from_node: "ZONE-INLAND-02",
        to_node: "NODE-SHLT-1",
        status: "OPEN",
        exact_coordinates: extractDemoV3SegmentCoords("SEG-DIRECT-ESCAPE-4"),
        is_synthetic: true,
      },
      {
        segment_id: "SEG-ESTUARY-BRIDGE-5",
        from_node: "ZONE-ESTUARY-03",
        to_node: "NODE-SHLT-1",
        status: "OPEN",
        exact_coordinates: extractDemoV3SegmentCoords("SEG-ESTUARY-BRIDGE-5"),
        is_synthetic: true,
      },
    ],
    zone_territories: DEMO_V3_ZONE_TERRITORIES,
    context_geojson: DEMO_V3_CONTEXT_GEOJSON,
    total_geojson_feature_count: DEMO_V3_RAW_FEATURES.length,
    hazard_timeline: [
      {
        zone_id: "ZONE-COASTAL-01",
        projected_arrival_minutes: 200,
        severity_index: 0.85,
        peak_metric_label: "Wind Speed",
        center: { lat: 27.48, lon: 94.9 },
        impact_radius_km: 4.5,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
      {
        zone_id: "ZONE-INLAND-02",
        projected_arrival_minutes: 260,
        severity_index: 0.65,
        peak_metric_label: "Wind Speed",
        center: { lat: 27.52, lon: 94.95 },
        impact_radius_km: 3.5,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
      {
        zone_id: "ZONE-ESTUARY-03",
        projected_arrival_minutes: 150,
        severity_index: 0.8,
        peak_metric_label: "Storm Surge",
        center: { lat: 27.46, lon: 94.98 },
        impact_radius_km: 3.0,
        visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
        validated_inundation_model: false,
      },
    ],
  },
};

export function getScenarioTopology(
  scenarioId: string | null | undefined
): ScenarioTopologyOverlay | null {
  if (!scenarioId) return null;
  return SCENARIO_TOPOLOGIES[scenarioId] ?? null;
}

/**
 * Stitches ordered polyline coordinates along a route's `segment_ids` using
 * complete segment geometries (preserving intermediate junction vertices).
 */
export function resolveRoutePolyline(
  overlay: ScenarioTopologyOverlay,
  segmentIds: string[],
  zoneId: string,
  destinationShelterId: string
): LonLat[] {
  const segMap = new Map(
    overlay.road_segments.map((seg) => [seg.segment_id, seg])
  );
  const points: LonLat[] = [];
  let currentNode = zoneId;
  for (const segId of segmentIds) {
    const seg = segMap.get(segId);
    if (!seg) continue;
    const reversed = seg.to_node === currentNode;
    const coordinates = reversed ? [...seg.exact_coordinates].reverse() : seg.exact_coordinates;
    currentNode = reversed ? seg.from_node : seg.to_node;
    for (const pt of coordinates) {
      const prev = points[points.length - 1];
      if (!prev || prev[0] !== pt[0] || prev[1] !== pt[1]) {
        points.push(pt);
      }
    }
  }
  if (points.length >= 2) {
    return points;
  }
  const zone = overlay.zones.find((z) => z.zone_id === zoneId);
  const shelter = overlay.shelters.find(
    (s) => s.shelter_id === destinationShelterId
  );
  if (zone && shelter) {
    return [zone.centroid, shelter.coordinates];
  }
  return [];
}
