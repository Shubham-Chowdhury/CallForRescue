import { getScenarioTopology } from "../../fixtures/scenarioTopologies";
import type { DistrictMapDataset } from "../../types/commandCenter";
import type { EvacuationPlanResponse } from "../../types/contracts";
import type {
  GeoJsonFeatureCollection,
  MapAnnotation,
} from "../operations-map/MapLibreVectorCanvas";

export interface ZoneRoutePreviewData {
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
  };
  zonesGeoJson: GeoJsonFeatureCollection;
  junctionsGeoJson: GeoJsonFeatureCollection;
  roadsGeoJson: GeoJsonFeatureCollection;
  routesGeoJson: GeoJsonFeatureCollection;
  hazardsGeoJson: GeoJsonFeatureCollection;
  sheltersGeoJson: GeoJsonFeatureCollection;
  contextGeoJson?: GeoJsonFeatureCollection;
  annotations: MapAnnotation[];
  originName: string;
}

const EMPTY_FC: GeoJsonFeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

function makeCirclePolygon(lon: number, lat: number, radiusDeg: number) {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    pts.push([
      lon + Math.cos(a) * radiusDeg * 1.15,
      lat + Math.sin(a) * radiusDeg,
    ]);
  }
  return [pts];
}

export function buildZoneRoutePreviewData(
  activePlan: EvacuationPlanResponse,
  selectedZoneId: string,
  dataset: DistrictMapDataset | null,
  isMockMode: boolean,
  scheduledClosures: Record<string, number>
): ZoneRoutePreviewData | null {
  const topology = getScenarioTopology(activePlan.scenario_id);
  const zoneTts = activePlan.zone_tts_results.find(
    (z) => z.zone_id === selectedZoneId
  );
  const zoneRoutes = activePlan.route_assessments.filter(
    (r) => r.zone_id === selectedZoneId
  );
  const zoneAllocations = activePlan.shelter_allocations.filter(
    (a) => a.zone_id === selectedZoneId && a.assigned_population > 0
  );
  const assignedShelterIds = new Set(zoneAllocations.map((a) => a.shelter_id));
  const primaryRouteId = zoneTts?.recommended_route_id ?? null;

  if (topology) {
    const zoneNode = topology.zones.find((z) => z.zone_id === selectedZoneId);
    const blockedSegmentIds = new Set(
      zoneRoutes.flatMap((r) => r.blocked_segments)
    );
    const primarySegIds = new Set(
      zoneRoutes.find((r) => r.route_id === primaryRouteId)?.segment_ids ?? []
    );
    const altSegIds = new Set(
      zoneRoutes
        .filter((r) => r.route_id !== primaryRouteId && r.is_available)
        .flatMap((r) => r.segment_ids)
    );

    const zonesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: topology.zones.map((z) => {
        const isOrigin = z.zone_id === selectedZoneId;
        const territory = topology.zone_territories?.[z.zone_id];
        return {
          type: "Feature",
          geometry: {
            type: "Polygon",
            coordinates:
              territory ?? makeCirclePolygon(z.centroid[0], z.centroid[1], 0.014),
          },
          properties: {
            zone_id: z.zone_id,
            name: z.name,
            population: z.population,
            is_selected: isOrigin,
            infeasible:
              isOrigin && zoneTts?.evacuation_feasible === false,
          },
        };
      }),
    };

    const roadsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: topology.road_segments.map((seg) => {
        const isBlocked =
          blockedSegmentIds.has(seg.segment_id) ||
          seg.status === "CLOSED" ||
          seg.status === "FLOODED";
        const closesAt = scheduledClosures[seg.segment_id];
        return {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: seg.exact_coordinates,
          },
          properties: {
            segment_id: seg.segment_id,
            status: isBlocked
              ? "CLOSED"
              : typeof closesAt === "number"
                ? "SCHEDULED_CLOSURE"
                : seg.status,
            blocked: isBlocked,
            scheduled_closure_min: typeof closesAt === "number" ? closesAt : null,
          },
        };
      }),
    };

    const routeFeatures: GeoJsonFeatureCollection["features"] = [];
    for (const seg of topology.road_segments) {
      const isPrimary = primarySegIds.has(seg.segment_id);
      const isAlt = !isPrimary && altSegIds.has(seg.segment_id);
      if (!isPrimary && !isAlt) continue;
      routeFeatures.push({
        type: "Feature",
        geometry: {
          type: "LineString",
          coordinates: seg.exact_coordinates,
        },
        properties: {
          segment_id: seg.segment_id,
          corridor_role: isPrimary ? "primary" : "alternative",
        },
      });
    }

    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: topology.shelters.map((s) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: s.coordinates,
        },
        properties: {
          shelter_id: s.shelter_id,
          name: s.name,
          available_capacity: s.available_capacity,
          assigned: assignedShelterIds.has(s.shelter_id),
        },
      })),
    };

    const junctionsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: topology.nodes
        .filter((n) => n.node_type === "junction")
        .map((n) => ({
          type: "Feature",
          geometry: {
            type: "Point",
            coordinates: [n.location.lon, n.location.lat],
          },
          properties: {
            node_id: n.node_id,
          },
        })),
    };

    const annotations: MapAnnotation[] = [];
    if (zoneNode) {
      annotations.push({
        id: `origin-${zoneNode.zone_id}`,
        kind: "zone",
        lon: zoneNode.centroid[0],
        lat: zoneNode.centroid[1],
        indexLabel: "ORIGIN",
        title: zoneNode.zone_id,
        subtitle: zoneNode.name,
        tone: zoneTts?.evacuation_feasible === false ? "orange" : "neutral",
      });
    }

    for (const shelter of topology.shelters) {
      if (
        assignedShelterIds.has(shelter.shelter_id) ||
        zoneRoutes.some((r) => r.destination_shelter_id === shelter.shelter_id)
      ) {
        const alloc = zoneAllocations.find(
          (a) => a.shelter_id === shelter.shelter_id
        );
        annotations.push({
          id: `shelter-${shelter.shelter_id}`,
          kind: "shelter",
          lon: shelter.coordinates[0],
          lat: shelter.coordinates[1],
          title: shelter.shelter_id,
          subtitle: alloc
            ? `${alloc.assigned_population.toLocaleString()} assigned`
            : "Candidate shelter",
          tone: alloc ? "safe" : "neutral",
          offsetY: -54,
        });
      }
    }

    for (const seg of topology.road_segments) {
      const closesAt = scheduledClosures[seg.segment_id];
      const isBlocked =
        blockedSegmentIds.has(seg.segment_id) ||
        seg.status === "CLOSED" ||
        seg.status === "FLOODED";
      if (!isBlocked && typeof closesAt !== "number") continue;
      const mid =
        seg.exact_coordinates[Math.floor(seg.exact_coordinates.length / 2)];
      if (!mid) continue;
      annotations.push({
        id: `seg-${seg.segment_id}`,
        kind: isBlocked ? "blocked" : "scheduled",
        lon: mid[0],
        lat: mid[1],
        title: isBlocked ? "BLOCKED" : `T+${closesAt}m`,
        subtitle: seg.segment_id,
        tone: isBlocked ? "orange" : "amber",
      });
    }

    return {
      bounds: topology.bounds,
      zonesGeoJson,
      junctionsGeoJson,
      roadsGeoJson,
      routesGeoJson: { type: "FeatureCollection", features: routeFeatures },
      hazardsGeoJson: EMPTY_FC,
      sheltersGeoJson,
      contextGeoJson: topology.context_geojson as GeoJsonFeatureCollection | undefined,
      annotations,
      originName: zoneNode?.name ?? selectedZoneId,
    };
  }

  // Mock dataset fallback when running in fixture mock mode
  if (isMockMode && dataset) {
    const zone = dataset.zones.find((z) => z.zone_id === selectedZoneId);
    const primaryRoute = zoneRoutes.find((r) => r.route_id === primaryRouteId);
    const primarySegIds = new Set(primaryRoute?.segment_ids ?? []);
    const blockedSegIds = new Set(
      zoneRoutes.flatMap((r) => r.blocked_segments)
    );

    const allPoints = [
      ...dataset.district_boundary,
      ...dataset.zones.flatMap((z) => z.polygon),
      ...dataset.shelters.map((s) => s.coordinates),
    ];
    const lons = allPoints.map((p) => p[0]);
    const lats = allPoints.map((p) => p[1]);
    const bounds =
      lons.length > 0 && lats.length > 0
        ? {
            minLon: Math.min(...lons) - 0.01,
            maxLon: Math.max(...lons) + 0.01,
            minLat: Math.min(...lats) - 0.01,
            maxLat: Math.max(...lats) + 0.01,
          }
        : { minLon: 94.88, maxLon: 95.04, minLat: 27.46, maxLat: 27.62 };

    const zonesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.zones.map((z) => ({
        type: "Feature",
        geometry: {
          type: "Polygon",
          coordinates: [z.polygon],
        },
        properties: {
          zone_id: z.zone_id,
          name: z.name,
          is_selected: z.zone_id === selectedZoneId,
        },
      })),
    };

    const roadsGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.road_segments.map((seg) => {
        const isBlocked =
          blockedSegIds.has(seg.segment_id) ||
          seg.status === "CLOSED" ||
          seg.status === "FLOODED";
        return {
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: seg.coordinates,
          },
          properties: {
            segment_id: seg.segment_id,
            status: isBlocked ? "CLOSED" : seg.status,
            blocked: isBlocked,
          },
        };
      }),
    };

    const routesGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.road_segments
        .filter((seg) => primarySegIds.has(seg.segment_id))
        .map((seg) => ({
          type: "Feature",
          geometry: {
            type: "LineString",
            coordinates: seg.coordinates,
          },
          properties: {
            segment_id: seg.segment_id,
            corridor_role: "primary",
          },
        })),
    };

    const sheltersGeoJson: GeoJsonFeatureCollection = {
      type: "FeatureCollection",
      features: dataset.shelters.map((s) => ({
        type: "Feature",
        geometry: {
          type: "Point",
          coordinates: s.coordinates,
        },
        properties: {
          shelter_id: s.shelter_id,
          name: s.name,
          assigned: assignedShelterIds.has(s.shelter_id),
        },
      })),
    };

    return {
      bounds,
      zonesGeoJson,
      junctionsGeoJson: EMPTY_FC,
      roadsGeoJson,
      routesGeoJson,
      hazardsGeoJson: EMPTY_FC,
      sheltersGeoJson,
      annotations: zone
        ? [
            {
              id: `origin-${zone.zone_id}`,
              kind: "zone",
              lon: zone.centroid[0],
              lat: zone.centroid[1],
              indexLabel: "ORIGIN",
              title: zone.zone_id,
              subtitle: zone.name,
              tone: "neutral",
            },
          ]
        : [],
      originName: zone?.name ?? selectedZoneId,
    };
  }

  return null;
}
