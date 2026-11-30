import type { LonLat } from "../types/commandCenter";

export interface ScenarioZoneNode {
  zone_id: string;
  name: string;
  centroid: LonLat;
  total_population: number;
  vulnerable_population: number;
  critical_facilities: string[];
}

export interface ScenarioShelterNode {
  shelter_id: string;
  name: string;
  node_id: string;
  shelter_kind: "HUMAN";
  coordinates: LonLat;
  total_capacity: number;
  occupied_capacity: number;
  available_capacity: number;
  has_medical_support: boolean;
  has_backup_power: boolean;
}

export interface ScenarioRoadSegmentEdge {
  segment_id: string;
  from_node: string;
  to_node: string;
  distance_km: number;
  base_travel_minutes: number;
  capacity_vehicles_per_hour: number;
  status: "OPEN" | "CONGESTED" | "RESTRICTED" | "CLOSED" | "FLOODED";
  /** Exact coordinate pair ONLY when both endpoints exist in backend scenario data. */
  exact_coordinates: [LonLat, LonLat] | null;
  unmapped_nodes: string[];
}

export interface ScenarioGeographicTopology {
  scenario_id: string;
  title: string;
  region_name: string;
  hazard_type: string;
  provenance_label: string;
  is_simulated: true;
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
  };
  zones: ScenarioZoneNode[];
  shelters: ScenarioShelterNode[];
  road_segments: ScenarioRoadSegmentEdge[];
  unmapped_junctions: string[];
}

function buildBounds(coords: LonLat[]) {
  const lons = coords.map((c) => c[0]);
  const lats = coords.map((c) => c[1]);
  const minLon = Math.min(...lons);
  const maxLon = Math.max(...lons);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const lonPad = Math.max((maxLon - minLon) * 0.25, 0.03);
  const latPad = Math.max((maxLat - minLat) * 0.25, 0.03);
  return {
    minLon: minLon - lonPad,
    maxLon: maxLon + lonPad,
    minLat: minLat - latPad,
    maxLat: maxLat + latPad,
  };
}

/**
 * Exact verified scenario topologies grounded in `origin/dev/engines:data/`.
 * IMPORTANT: Intermediate junctions (`NODE-JCT-1`, `NODE-JCT-CENTRAL`) have no
 * coordinates in the backend scenario JSONs; they are deliberately left unmapped
 * (`exact_coordinates: null`) rather than inventing synthetic coordinates.
 */
const SCENARIO_TOPOLOGIES: Record<string, ScenarioGeographicTopology> = {
  "coastal-cyclone-hist-01": (() => {
    const zones: ScenarioZoneNode[] = [
      {
        zone_id: "ZONE-COASTAL-01",
        name: "Coastal Estuary Flats",
        centroid: [94.9, 27.48],
        total_population: 4500,
        vulnerable_population: 850,
        critical_facilities: ["Primary Clinic A", "Subansiri Pump House"],
      },
      {
        zone_id: "ZONE-INLAND-02",
        name: "Lower Embankment Village",
        centroid: [94.95, 27.52],
        total_population: 6200,
        vulnerable_population: 1100,
        critical_facilities: ["Community Health Subcenter", "Power Substation B"],
      },
    ];
    const shelters: ScenarioShelterNode[] = [
      {
        shelter_id: "SHLT-HIGH-GROUND-01",
        name: "Subansiri District Polytech Relief Center",
        node_id: "NODE-SHLT-1",
        shelter_kind: "HUMAN",
        coordinates: [95.02, 27.6],
        total_capacity: 15000,
        occupied_capacity: 2000,
        available_capacity: 13000,
        has_medical_support: true,
        has_backup_power: true,
      },
    ];
    const coordIndex = new Map<string, LonLat>([
      ["ZONE-COASTAL-01", [94.9, 27.48]],
      ["ZONE-INLAND-02", [94.95, 27.52]],
      ["NODE-SHLT-1", [95.02, 27.6]],
    ]);
    const rawSegments = [
      {
        segment_id: "SEG-COASTAL-LINK-1",
        from_node: "ZONE-COASTAL-01",
        to_node: "NODE-JCT-1",
        distance_km: 8.2,
        base_travel_minutes: 18.0,
        capacity_vehicles_per_hour: 900,
        status: "OPEN" as const,
      },
      {
        segment_id: "SEG-MAIN-HIGHWAY-2",
        from_node: "NODE-JCT-1",
        to_node: "NODE-SHLT-1",
        distance_km: 14.5,
        base_travel_minutes: 22.0,
        capacity_vehicles_per_hour: 1600,
        status: "OPEN" as const,
      },
      {
        segment_id: "SEG-LOWER-CAUSEWAY-3",
        from_node: "ZONE-INLAND-02",
        to_node: "NODE-JCT-1",
        distance_km: 11.0,
        base_travel_minutes: 25.0,
        capacity_vehicles_per_hour: 750,
        status: "CONGESTED" as const,
      },
      {
        segment_id: "SEG-DIRECT-ESCAPE-4",
        from_node: "ZONE-INLAND-02",
        to_node: "NODE-SHLT-1",
        distance_km: 21.0,
        base_travel_minutes: 38.0,
        capacity_vehicles_per_hour: 1100,
        status: "OPEN" as const,
      },
    ];
    const road_segments: ScenarioRoadSegmentEdge[] = rawSegments.map((seg) => {
      const fromCoord = coordIndex.get(seg.from_node);
      const toCoord = coordIndex.get(seg.to_node);
      const unmapped: string[] = [];
      if (!fromCoord) unmapped.push(seg.from_node);
      if (!toCoord) unmapped.push(seg.to_node);
      return {
        ...seg,
        exact_coordinates: fromCoord && toCoord ? [fromCoord, toCoord] : null,
        unmapped_nodes: unmapped,
      };
    });
    return {
      scenario_id: "coastal-cyclone-hist-01",
      title: "Cyclone Storm Surge Benchmark — Subansiri Coastal Basin",
      region_name: "Subansiri Coastal Basin",
      hazard_type: "coastal_surge",
      provenance_label:
        "Calibrated Regional Simulation (Subansiri Estuary Benchmark)",
      is_simulated: true,
      bounds: buildBounds([
        ...zones.map((z) => z.centroid),
        ...shelters.map((s) => s.coordinates),
      ]),
      zones,
      shelters,
      road_segments,
      unmapped_junctions: ["NODE-JCT-1"],
    };
  })(),

  "flash-flood-sim-02": (() => {
    const zones: ScenarioZoneNode[] = [
      {
        zone_id: "ZONE-NORTH-SECTOR-A",
        name: "Upper Floodplain Colony",
        centroid: [91.73, 26.18],
        total_population: 5200,
        vulnerable_population: 1200,
        critical_facilities: [
          "District General Hospital",
          "Water Filtration Station #1",
        ],
      },
      {
        zone_id: "ZONE-SOUTH-ISLAND-B",
        name: "Low Island Settlement",
        centroid: [91.76, 26.14],
        total_population: 3100,
        vulnerable_population: 950,
        critical_facilities: ["Primary School Shelter Support"],
      },
    ];
    const shelters: ScenarioShelterNode[] = [
      {
        shelter_id: "SHLT-STADIUM-CAMPUS-01",
        name: "Guwahati Indoor Sports Stadium Complex",
        node_id: "NODE-SHELTER-NORTH",
        shelter_kind: "HUMAN",
        coordinates: [91.8, 26.22],
        total_capacity: 15000,
        occupied_capacity: 3000,
        available_capacity: 12000,
        has_medical_support: true,
        has_backup_power: true,
      },
    ];
    const coordIndex = new Map<string, LonLat>([
      ["ZONE-NORTH-SECTOR-A", [91.73, 26.18]],
      ["ZONE-SOUTH-ISLAND-B", [91.76, 26.14]],
      ["NODE-SHELTER-NORTH", [91.8, 26.22]],
    ]);
    const rawSegments = [
      {
        segment_id: "SEG-EMBANKMENT-ACCESS-1",
        from_node: "ZONE-NORTH-SECTOR-A",
        to_node: "NODE-JCT-CENTRAL",
        distance_km: 6.5,
        base_travel_minutes: 14.0,
        capacity_vehicles_per_hour: 1100,
        status: "OPEN" as const,
      },
      {
        segment_id: "SEG-ISLAND-BRIDGE-2",
        from_node: "ZONE-SOUTH-ISLAND-B",
        to_node: "NODE-JCT-CENTRAL",
        distance_km: 4.8,
        base_travel_minutes: 12.0,
        capacity_vehicles_per_hour: 600,
        status: "FLOODED" as const,
      },
      {
        segment_id: "SEG-HIGHWAY-ESCAPE-3",
        from_node: "NODE-JCT-CENTRAL",
        to_node: "NODE-SHELTER-NORTH",
        distance_km: 12.0,
        base_travel_minutes: 20.0,
        capacity_vehicles_per_hour: 2000,
        status: "OPEN" as const,
      },
    ];
    const road_segments: ScenarioRoadSegmentEdge[] = rawSegments.map((seg) => {
      const fromCoord = coordIndex.get(seg.from_node);
      const toCoord = coordIndex.get(seg.to_node);
      const unmapped: string[] = [];
      if (!fromCoord) unmapped.push(seg.from_node);
      if (!toCoord) unmapped.push(seg.to_node);
      return {
        ...seg,
        exact_coordinates: fromCoord && toCoord ? [fromCoord, toCoord] : null,
        unmapped_nodes: unmapped,
      };
    });
    return {
      scenario_id: "flash-flood-sim-02",
      title: "Rapid Flash Flood Inundation — Brahmaputra Sector 4",
      region_name: "Brahmaputra Sector 4",
      hazard_type: "flash_flood",
      provenance_label: "Synthetic Simulation (Hydrological Stress Model)",
      is_simulated: true,
      bounds: buildBounds([
        ...zones.map((z) => z.centroid),
        ...shelters.map((s) => s.coordinates),
      ]),
      zones,
      shelters,
      road_segments,
      unmapped_junctions: ["NODE-JCT-CENTRAL"],
    };
  })(),
};

export function getScenarioTopology(
  scenarioId: string | undefined | null
): ScenarioGeographicTopology | null {
  if (!scenarioId) return null;
  return SCENARIO_TOPOLOGIES[scenarioId] ?? null;
}
