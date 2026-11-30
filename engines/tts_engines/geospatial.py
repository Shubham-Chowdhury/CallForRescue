"""Synthetic geospatial topology & simulated hazard-horizon overlay validator (B3, B4, HO-PRD-011).

Ensures:
1. Every road-network node (including junction nodes like NODE-JCT-1) has valid coordinates.
2. Every RoadSegment has an internally consistent LineString geometry connecting from_node -> to_node.
3. Optional territorial zone polygons are closed rings consistent with zone centroids.
4. Contextual layers (terrain contours, river geometry, settlement boundaries, contextual roads)
   are explicitly labeled `is_synthetic=True` and non-routable (`routable=False`).
5. Hazard visualization distinguishes simulated zone-impact arrival horizons from
   validated hydrological flood inundation polygons (`validated_inundation_model=False`).
"""

from __future__ import annotations

import json
from pathlib import Path

from pydantic import BaseModel, Field
from tts_contracts import GeoPoint, HazardImpactResult, ScenarioDataset


class NodeCoordinate(BaseModel):
    """Named graph node with synthetic coordinates."""

    node_id: str
    node_type: str = Field(..., pattern="^(zone|junction|shelter)$")
    location: GeoPoint
    is_synthetic: bool = True


class SegmentGeometry(BaseModel):
    """LineString geometry ([lon, lat] pairs) for a RoadSegment."""

    segment_id: str
    from_node: str
    to_node: str
    coordinates_lon_lat: list[list[float]] = Field(..., min_length=2)
    is_synthetic: bool = True


class ZoneTerritorialPolygon(BaseModel):
    """Synthetic territorial boundary polygon for a PopulationZone."""

    zone_id: str
    name: str
    boundary_lon_lat: list[list[float]] = Field(..., min_length=4)
    label: str = "SYNTHETIC_TERRITORIAL_BOUNDARY"
    is_synthetic: bool = True


class ContextualFeature(BaseModel):
    """Non-routable synthetic cartographic context feature (terrain, river, settlement, feeder road)."""

    feature_id: str
    layer: str = Field(
        ...,
        pattern="^(terrain_contour|river_geometry|settlement_boundary|contextual_road)$",
    )
    geometry_type: str = Field(..., pattern="^(LineString|Polygon)$")
    coordinates: list[list[float]] | list[list[list[float]]]
    properties: dict[str, object] = Field(default_factory=dict)
    routable: bool = False
    is_synthetic: bool = True


class ZoneHazardHorizon(BaseModel):
    """Simulated zone-level hazard arrival horizon (NOT a hydrological flood polygon)."""

    zone_id: str
    projected_arrival_minutes: float = Field(..., ge=0.0)
    severity_index: float = Field(..., ge=0.0, le=1.0)
    peak_metric_label: str
    center: GeoPoint
    impact_radius_km: float = Field(..., gt=0.0)
    visualization_type: str = Field(default="SIMULATED_ZONE_IMPACT_HORIZON")
    validated_inundation_model: bool = False


class SyntheticGeospatialOverlay(BaseModel):
    """Complete synthetic geospatial & hazard-timeline overlay for a ScenarioDataset."""

    scenario_id: str
    data_provenance: str = "SYNTHETIC_GEOSPATIAL_TOPOLOGY"
    is_synthetic: bool = True
    disclaimer: str
    nodes: list[NodeCoordinate]
    segment_geometries: list[SegmentGeometry]
    zone_polygons: list[ZoneTerritorialPolygon] = Field(default_factory=list)
    context_features: list[ContextualFeature] = Field(default_factory=list)
    hazard_timeline: list[ZoneHazardHorizon]


def load_and_validate_geospatial_overlay(
    dataset: ScenarioDataset,
    geo_path: Path,
) -> SyntheticGeospatialOverlay:
    """Load a synthetic geospatial overlay JSON and validate 1:1 consistency with ScenarioDataset."""
    raw = json.loads(geo_path.read_text(encoding="utf-8"))
    overlay = SyntheticGeospatialOverlay.model_validate(raw)

    if overlay.scenario_id != dataset.metadata.scenario_id:
        raise ValueError(f"Scenario ID mismatch: {overlay.scenario_id} != {dataset.metadata.scenario_id}")
    if not overlay.is_synthetic:
        raise ValueError("Prototype geospatial overlay must be explicitly marked is_synthetic=True")

    node_map = {n.node_id: n for n in overlay.nodes}
    seg_geo_map = {g.segment_id: g for g in overlay.segment_geometries}
    horizon_map = {h.zone_id: h for h in overlay.hazard_timeline}
    dataset_seg_ids = {s.segment_id for s in dataset.road_segments}
    dataset_zone_ids = {z.zone_id for z in dataset.zones}

    # Verify all zones have node coordinates and hazard horizons
    for z in dataset.zones:
        if z.zone_id not in node_map:
            raise ValueError(f"Missing node coordinate for zone {z.zone_id}")
        if z.zone_id not in horizon_map:
            raise ValueError(f"Missing hazard horizon for zone {z.zone_id}")
        if horizon_map[z.zone_id].validated_inundation_model:
            raise ValueError("Cannot mark unvalidated zone-impact horizon as validated inundation model")

    # Verify territorial polygons if present
    for poly in overlay.zone_polygons:
        if poly.zone_id not in dataset_zone_ids:
            raise ValueError(f"Unknown zone_id in zone_polygons: {poly.zone_id}")
        if not poly.is_synthetic:
            raise ValueError(f"Zone polygon {poly.zone_id} must be marked is_synthetic=True")
        if poly.boundary_lon_lat[0] != poly.boundary_lon_lat[-1]:
            raise ValueError(f"Zone polygon {poly.zone_id} ring must be closed (first == last)")

    # Verify contextual features are strictly non-routable and synthetic
    for cf in overlay.context_features:
        if cf.routable:
            raise ValueError(f"Contextual feature {cf.feature_id} must have routable=False")
        if not cf.is_synthetic:
            raise ValueError(f"Contextual feature {cf.feature_id} must have is_synthetic=True")
        if cf.feature_id in dataset_seg_ids:
            raise ValueError(f"Contextual feature {cf.feature_id} collides with engine RoadSegment ID")

    # Verify all shelters have matching node coordinates
    for s in dataset.shelters:
        if s.node_id not in node_map:
            raise ValueError(f"Missing node coordinate for shelter node {s.node_id}")
        n_loc = node_map[s.node_id].location
        if abs(n_loc.lat - s.location.lat) > 1e-5 or abs(n_loc.lon - s.location.lon) > 1e-5:
            raise ValueError(f"Shelter coordinate mismatch on {s.shelter_id}")

    # Verify all road segments have endpoints and matching LineString start/end
    for seg in dataset.road_segments:
        if seg.from_node not in node_map or seg.to_node not in node_map:
            raise ValueError(f"Missing endpoint node coordinate for segment {seg.segment_id}")
        geo = seg_geo_map.get(seg.segment_id)
        if not geo:
            raise ValueError(f"Missing LineString geometry for segment {seg.segment_id}")
        if geo.from_node != seg.from_node or geo.to_node != seg.to_node:
            raise ValueError(f"Segment endpoint mismatch on {seg.segment_id}")
        u_loc = node_map[seg.from_node].location
        v_loc = node_map[seg.to_node].location
        start_lon, start_lat = geo.coordinates_lon_lat[0]
        end_lon, end_lat = geo.coordinates_lon_lat[-1]
        if abs(start_lon - u_loc.lon) > 1e-5 or abs(start_lat - u_loc.lat) > 1e-5:
            raise ValueError(f"Segment {seg.segment_id} geometry start != from_node {seg.from_node}")
        if abs(end_lon - v_loc.lon) > 1e-5 or abs(end_lat - v_loc.lat) > 1e-5:
            raise ValueError(f"Segment {seg.segment_id} geometry end != to_node {seg.to_node}")

    return overlay


def sync_hazard_timeline_with_impacts(
    overlay: SyntheticGeospatialOverlay,
    hazard_impacts: list[HazardImpactResult],
) -> SyntheticGeospatialOverlay:
    """Update hazard_timeline horizons using current engine-calculated HazardImpactResult values.

    Preserves `validated_inundation_model=False` and `visualization_type='SIMULATED_ZONE_IMPACT_HORIZON'`.
    """
    impact_by_zone = {h.zone_id: h for h in hazard_impacts}
    updated_timeline: list[ZoneHazardHorizon] = []
    for horizon in overlay.hazard_timeline:
        impact = impact_by_zone.get(horizon.zone_id)
        if impact is not None:
            updated_timeline.append(
                horizon.model_copy(
                    update={
                        "projected_arrival_minutes": impact.time_to_impact_minutes,
                        "severity_index": impact.hazard_severity_index,
                        "validated_inundation_model": False,
                        "visualization_type": "SIMULATED_ZONE_IMPACT_HORIZON",
                    }
                )
            )
        else:
            updated_timeline.append(horizon)
    return overlay.model_copy(update={"hazard_timeline": updated_timeline})


def load_geospatial_overlay_with_impacts(
    dataset: ScenarioDataset,
    geo_path: Path,
    hazard_impacts: list[HazardImpactResult],
) -> SyntheticGeospatialOverlay:
    """Load, validate, and synchronize a synthetic geospatial overlay with live engine hazard impacts."""
    overlay = load_and_validate_geospatial_overlay(dataset, geo_path)
    return sync_hazard_timeline_with_impacts(overlay, hazard_impacts)


def overlay_to_geojson_feature_collection(
    dataset: ScenarioDataset,
    overlay: SyntheticGeospatialOverlay,
) -> dict[str, object]:
    """Export a validated SyntheticGeospatialOverlay as an offline RFC 7946 GeoJSON FeatureCollection."""
    features: list[dict[str, object]] = []
    seg_status_map = {s.segment_id: s.status.value for s in dataset.road_segments}

    for poly in overlay.zone_polygons:
        features.append(
            {
                "type": "Feature",
                "id": poly.zone_id,
                "geometry": {"type": "Polygon", "coordinates": [poly.boundary_lon_lat]},
                "properties": {
                    "layer": "zone_territory",
                    "zone_id": poly.zone_id,
                    "name": poly.name,
                    "label": poly.label,
                    "is_synthetic": True,
                    "routable": False,
                },
            }
        )

    for seg in overlay.segment_geometries:
        features.append(
            {
                "type": "Feature",
                "id": seg.segment_id,
                "geometry": {"type": "LineString", "coordinates": seg.coordinates_lon_lat},
                "properties": {
                    "layer": "operational_road",
                    "segment_id": seg.segment_id,
                    "from_node": seg.from_node,
                    "to_node": seg.to_node,
                    "status": seg_status_map.get(seg.segment_id, "OPEN"),
                    "routable": True,
                    "is_synthetic": True,
                },
            }
        )

    for node in overlay.nodes:
        features.append(
            {
                "type": "Feature",
                "id": node.node_id,
                "geometry": {"type": "Point", "coordinates": [node.location.lon, node.location.lat]},
                "properties": {
                    "layer": "network_node",
                    "node_id": node.node_id,
                    "node_type": node.node_type,
                    "is_synthetic": True,
                    "routable": False,
                },
            }
        )

    for cf in overlay.context_features:
        coords: object = [cf.coordinates] if cf.geometry_type == "Polygon" else cf.coordinates
        features.append(
            {
                "type": "Feature",
                "id": cf.feature_id,
                "geometry": {"type": cf.geometry_type, "coordinates": coords},
                "properties": {
                    **cf.properties,
                    "feature_id": cf.feature_id,
                    "layer": cf.layer,
                    "routable": False,
                    "is_synthetic": True,
                },
            }
        )

    return {
        "type": "FeatureCollection",
        "properties": {
            "scenario_id": overlay.scenario_id,
            "data_provenance": overlay.data_provenance,
            "is_synthetic": True,
            "validated_inundation_model": False,
            "disclaimer": overlay.disclaimer,
        },
        "features": features,
    }
