import dataset from "../../../data/scenarios/brahmaputra-flood-response-demo.json";
import hazard from "../../../data/scenarios/brahmaputra-flood-response-demo-hazard-feed.json";
import geospatial from "../../../data/geospatial/brahmaputra-flood-response-demo-geo.json";
import type { LonLat } from "../types/commandCenter";
import type {
  ScenarioNodeCoordinate,
  ScenarioRoadSegmentEdge,
  ScenarioTopologyOverlay,
} from "./scenarioTopologies";

const features = geospatial.features;
const roadGeometries = new Map(
  features
    .filter((feature) => feature.properties.layer === "operational_road")
    .map((feature) => [feature.properties.id, feature.geometry.coordinates as LonLat[]])
);

const nodes: ScenarioNodeCoordinate[] = [
  ...dataset.zones.map((zone) => ({
    node_id: zone.zone_id,
    node_type: "zone" as const,
    location: zone.centroid,
    is_synthetic: true as const,
  })),
  ...dataset.shelters.map((shelter) => ({
    node_id: shelter.node_id,
    node_type: "shelter" as const,
    location: shelter.location,
    is_synthetic: true as const,
  })),
  ...features
    .filter((feature) => feature.properties.layer === "junction")
    .map((feature) => {
      const [lon, lat] = feature.geometry.coordinates as LonLat;
      return {
        node_id: String(feature.properties.id),
        node_type: "junction" as const,
        location: { lat, lon },
        is_synthetic: true as const,
      };
    }),
];

const zoneGeometry = new Map(dataset.zones.map((zone) => [zone.zone_id, zone.centroid]));

export const brahmaputraFloodTopology: ScenarioTopologyOverlay = {
  scenario_id: dataset.metadata.scenario_id,
  region_name: dataset.metadata.region_name,
  data_provenance: "SYNTHETIC_GEOSPATIAL_TOPOLOGY",
  is_synthetic: true,
  disclaimer: geospatial.disclaimer,
  bounds: { minLon: 94.19, maxLon: 94.65, minLat: 27.20, maxLat: 27.47 },
  nodes,
  zones: dataset.zones.map((zone) => ({
    zone_id: zone.zone_id,
    name: zone.name,
    centroid: [zone.centroid.lon, zone.centroid.lat],
    population: zone.total_population,
  })),
  shelters: dataset.shelters.map((shelter) => ({
    ...shelter,
    coordinates: [shelter.location.lon, shelter.location.lat],
  })),
  road_segments: dataset.road_segments.map((segment) => ({
    segment_id: segment.segment_id,
    from_node: segment.from_node,
    to_node: segment.to_node,
    status: segment.status as ScenarioRoadSegmentEdge["status"],
    exact_coordinates: roadGeometries.get(segment.segment_id) ?? [],
    is_synthetic: true,
  })),
  hazard_timeline: hazard.zone_signals.flatMap((signal) => {
    const center = zoneGeometry.get(signal.zone_id);
    if (!center) return [];
    return [{
      zone_id: signal.zone_id,
      projected_arrival_minutes: signal.projected_arrival_minutes,
      severity_index: signal.raw_intensity_score,
      peak_metric_label: signal.peak_metric_label,
      center,
      impact_radius_km: 2,
      visualization_type: "SIMULATED_ZONE_IMPACT_HORIZON",
      validated_inundation_model: false,
    }];
  }),
  context_geojson: {
    type: "FeatureCollection",
    features: features
      .filter((feature) => feature.properties.layer === "river_geometry")
      .map((feature) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: feature.geometry.coordinates },
        properties: { layer: "river_geometry", id: feature.properties.id },
      })),
  },
  total_geojson_feature_count: features.length,
};

