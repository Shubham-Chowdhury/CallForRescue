import "maplibre-gl/dist/maplibre-gl.css";
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type GeoJSONSource,
  type StyleSpecification,
} from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";

export interface GeoJsonFeatureCollection {
  type: "FeatureCollection";
  features: Array<{
    type: "Feature";
    geometry: {
      type: "Point" | "LineString" | "Polygon";
      coordinates: unknown;
    };
    properties: Record<string, string | number | boolean | null>;
  }>;
}

export interface MapLibreVectorCanvasProps {
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
  };
  zonesGeoJson: GeoJsonFeatureCollection;
  roadsGeoJson: GeoJsonFeatureCollection;
  routesGeoJson: GeoJsonFeatureCollection;
  hazardsGeoJson: GeoJsonFeatureCollection;
  sheltersGeoJson: GeoJsonFeatureCollection;
  zoomScale: number;
  onWebGLUnsupported: () => void;
  onSelectFeature?: (
    kind: "zone" | "shelter" | "road",
    id: string,
    blocked?: boolean
  ) => void;
  ariaLabel: string;
}

function createOfflineVectorStyle(): StyleSpecification {
  return {
    version: 8,
    name: "tts-offline-geojson-style",
    sources: {},
    layers: [
      {
        id: "tts-bg",
        type: "background",
        paint: {
          "background-color": "#f1f5f9",
        },
      },
    ],
  };
}

export function isWebGLSupported(): boolean {
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl")
    );
  } catch {
    return false;
  }
}

/**
 * Offline-safe MapLibre GL JS vector GeoJSON renderer (`ADR-008`).
 * - Configures bundled Vite worker URL (`maplibre-gl-worker.mjs?url`) so production
 *   and offline PWA builds never attempt missing relative worker fetches.
 * - Uses a local GeoJSON-only `StyleSpecification` (no external tile CDN dependency)
 *   and invokes `onWebGLUnsupported` cleanly when WebGL is absent.
 */
export function MapLibreVectorCanvas({
  bounds,
  zonesGeoJson,
  roadsGeoJson,
  routesGeoJson,
  hazardsGeoJson,
  sheltersGeoJson,
  zoomScale,
  onWebGLUnsupported,
  onSelectFeature,
  ariaLabel,
}: MapLibreVectorCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const baseZoomRef = useRef<number | null>(null);
  const selectFeatureRef = useRef(onSelectFeature);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    selectFeatureRef.current = onSelectFeature;
  }, [onSelectFeature]);

  useEffect(() => {
    if (!containerRef.current) return;
    if (!isWebGLSupported()) {
      onWebGLUnsupported();
      return;
    }

    let disposed = false;
    try {
      setWorkerUrl(maplibreWorkerUrl);

      const centerLon = (bounds.minLon + bounds.maxLon) / 2;
      const centerLat = (bounds.minLat + bounds.maxLat) / 2;

      const map = new MapLibreMap({
        container: containerRef.current,
        style: createOfflineVectorStyle(),
        center: [centerLon, centerLat],
        zoom: 11,
        attributionControl: false,
      });
      mapRef.current = map;

      map.on("load", () => {
        if (disposed) return;

        type GeoJsonSourceInput = Parameters<GeoJSONSource["setData"]>[0];
        map.addSource("tts-zones", {
          type: "geojson",
          data: zonesGeoJson as unknown as GeoJsonSourceInput,
        });
        map.addSource("tts-hazards", {
          type: "geojson",
          data: hazardsGeoJson as unknown as GeoJsonSourceInput,
        });
        map.addSource("tts-roads", {
          type: "geojson",
          data: roadsGeoJson as unknown as GeoJsonSourceInput,
        });
        map.addSource("tts-routes", {
          type: "geojson",
          data: routesGeoJson as unknown as GeoJsonSourceInput,
        });
        map.addSource("tts-shelters", {
          type: "geojson",
          data: sheltersGeoJson as unknown as GeoJsonSourceInput,
        });

        map.addLayer({
          id: "tts-zones-fill",
          type: "fill",
          source: "tts-zones",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": "#94a3b8",
            "fill-opacity": 0.18,
          },
        });
        map.addLayer({
          id: "tts-zones-outline",
          type: "line",
          source: "tts-zones",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "line-color": "#475569",
            "line-width": 1.5,
          },
        });
        map.addLayer({
          id: "tts-hazards-fill",
          type: "fill",
          source: "tts-hazards",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": [
              "case",
              ["==", ["get", "severity"], "EXTREME"],
              "#b91c1c",
              "#d97706",
            ],
            "fill-opacity": 0.28,
          },
        });
        map.addLayer({
          id: "tts-hazards-point",
          type: "circle",
          source: "tts-hazards",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 22,
            "circle-color": "#b91c1c",
            "circle-opacity": 0.2,
            "circle-stroke-color": "#b45309",
            "circle-stroke-width": 2,
          },
        });
        map.addLayer({
          id: "tts-roads-line",
          type: "line",
          source: "tts-roads",
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "blocked"], true],
              "#b91c1c",
              "#475569",
            ],
            "line-width": [
              "case",
              ["==", ["get", "blocked"], true],
              4,
              2.5,
            ],
          },
        });
        map.addLayer({
          id: "tts-routes-line",
          type: "line",
          source: "tts-routes",
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "available"], false],
              "#b91c1c",
              ["==", ["get", "primary"], true],
              "#0f766e",
              "#1d4ed8",
            ],
            "line-width": [
              "case",
              ["==", ["get", "primary"], true],
              4.5,
              3,
            ],
          },
        });
        map.addLayer({
          id: "tts-zones-point",
          type: "circle",
          source: "tts-zones",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "highlighted"], true],
              11,
              8,
            ],
            "circle-color": "#ffffff",
            "circle-stroke-color": [
              "case",
              ["==", ["get", "highlighted"], true],
              "#1d4ed8",
              "#0f172a",
            ],
            "circle-stroke-width": [
              "case",
              ["==", ["get", "highlighted"], true],
              3,
              2,
            ],
          },
        });
        map.addLayer({
          id: "tts-shelters-point",
          type: "circle",
          source: "tts-shelters",
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "highlighted"], true],
              11,
              8,
            ],
            "circle-color": [
              "case",
              ["==", ["get", "shelter_kind"], "HUMAN"],
              "#0f766e",
              "#7c2d12",
            ],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
          },
        });

        const interactiveLayers = [
          "tts-zones-point",
          "tts-shelters-point",
          "tts-roads-line",
        ];
        for (const layerId of interactiveLayers) {
          map.on("mouseenter", layerId, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", layerId, () => {
            map.getCanvas().style.cursor = "";
          });
        }

        map.on("click", "tts-zones-point", (ev) => {
          const id = ev.features?.[0]?.properties?.id;
          if (typeof id === "string") {
            selectFeatureRef.current?.("zone", id);
          }
        });
        map.on("click", "tts-shelters-point", (ev) => {
          const id = ev.features?.[0]?.properties?.id;
          if (typeof id === "string") {
            selectFeatureRef.current?.("shelter", id);
          }
        });
        map.on("click", "tts-roads-line", (ev) => {
          const props = ev.features?.[0]?.properties;
          if (typeof props?.id === "string") {
            selectFeatureRef.current?.("road", props.id, Boolean(props.blocked));
          }
        });

        map.resize();
        map.fitBounds(
          [
            [bounds.minLon, bounds.minLat],
            [bounds.maxLon, bounds.maxLat],
          ],
          { padding: 36, animate: false }
        );
        baseZoomRef.current = map.getZoom();
        setMapReady(true);
      });

      map.on("error", () => {
        if (!disposed) {
          onWebGLUnsupported();
        }
      });

      return () => {
        disposed = true;
        setMapReady(false);
        baseZoomRef.current = null;
        map.remove();
        mapRef.current = null;
      };
    } catch {
      onWebGLUnsupported();
      return undefined;
    }
  }, [
    bounds.minLon,
    bounds.maxLon,
    bounds.minLat,
    bounds.maxLat,
    onWebGLUnsupported,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const updateSource = (id: string, data: GeoJsonFeatureCollection) => {
      const src = map.getSource(id) as GeoJSONSource | undefined;
      src?.setData(data as unknown as Parameters<GeoJSONSource["setData"]>[0]);
    };
    updateSource("tts-zones", zonesGeoJson);
    updateSource("tts-roads", roadsGeoJson);
    updateSource("tts-routes", routesGeoJson);
    updateSource("tts-hazards", hazardsGeoJson);
    updateSource("tts-shelters", sheltersGeoJson);
  }, [
    mapReady,
    zonesGeoJson,
    roadsGeoJson,
    routesGeoJson,
    hazardsGeoJson,
    sheltersGeoJson,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    if (zoomScale === 1) {
      map.fitBounds(
        [
          [bounds.minLon, bounds.minLat],
          [bounds.maxLon, bounds.maxLat],
        ],
        { padding: 36, animate: false }
      );
      baseZoomRef.current = map.getZoom();
      return;
    }
    const baseZoom = baseZoomRef.current ?? map.getZoom();
    map.setZoom(Math.max(1, baseZoom + Math.log2(zoomScale)));
  }, [bounds, zoomScale, mapReady]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={ariaLabel}
      data-testid="maplibre-vector-canvas"
      style={{
        width: "100%",
        height: "440px",
        border: "1px solid var(--tts-border-strong)",
        borderRadius: "var(--tts-radius-sm)",
        overflow: "hidden",
      }}
    />
  );
}
