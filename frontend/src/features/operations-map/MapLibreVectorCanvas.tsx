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

const EMPTY_COLLECTION: GeoJsonFeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

export interface MapLibreVectorCanvasProps {
  bounds: {
    minLon: number;
    maxLon: number;
    minLat: number;
    maxLat: number;
  };
  zonesGeoJson: GeoJsonFeatureCollection;
  junctionsGeoJson?: GeoJsonFeatureCollection;
  roadsGeoJson: GeoJsonFeatureCollection;
  routesGeoJson: GeoJsonFeatureCollection;
  hazardsGeoJson: GeoJsonFeatureCollection;
  sheltersGeoJson: GeoJsonFeatureCollection;
  zoomScale: number;
  onWebGLUnsupported: () => void;
  onSelectFeature?: (
    kind: "zone" | "shelter" | "road" | "junction",
    id: string,
    blocked?: boolean
  ) => void;
  fullBleed?: boolean;
  ariaLabel: string;
}

function createOfflineVectorStyle(): StyleSpecification {
  return {
    version: 8,
    name: "tts-carbon-monochrome-style",
    sources: {},
    layers: [
      {
        id: "tts-bg",
        type: "background",
        paint: {
          "background-color": "#111211",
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
 * Offline-safe MapLibre GL JS vector GeoJSON renderer (`ADR-008` + `C14`).
 * - Configures bundled Vite worker URL (`maplibre-gl-worker.mjs?url`) so production
 *   and offline PWA builds never attempt missing relative worker fetches.
 * - Renders synthetic zones, intermediate junctions, complete road LineStrings,
 *   recommended & alternative routes, shelters, and simulated hazard impact horizons.
 */
export function MapLibreVectorCanvas({
  bounds,
  zonesGeoJson,
  junctionsGeoJson = EMPTY_COLLECTION,
  roadsGeoJson,
  routesGeoJson,
  hazardsGeoJson,
  sheltersGeoJson,
  zoomScale,
  onWebGLUnsupported,
  onSelectFeature,
  fullBleed = false,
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
    const container = containerRef.current;
    if (!container) return;
    if (!isWebGLSupported()) {
      onWebGLUnsupported();
      return;
    }

    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    try {
      setWorkerUrl(maplibreWorkerUrl);

      const centerLon = (bounds.minLon + bounds.maxLon) / 2;
      const centerLat = (bounds.minLat + bounds.maxLat) / 2;

      const map = new MapLibreMap({
        container,
        style: createOfflineVectorStyle(),
        center: [centerLon, centerLat],
        zoom: 11,
        attributionControl: false,
      });
      mapRef.current = map;

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          if (!disposed) {
            map.resize();
          }
        });
        resizeObserver.observe(container);
      }

      map.on("load", () => {
        if (disposed) return;

        type GeoJsonSourceInput = Parameters<GeoJSONSource["setData"]>[0];
        map.addSource("tts-zones", {
          type: "geojson",
          data: zonesGeoJson as unknown as GeoJsonSourceInput,
        });
        map.addSource("tts-junctions", {
          type: "geojson",
          data: junctionsGeoJson as unknown as GeoJsonSourceInput,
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
            "fill-color": "#20221f",
            "fill-opacity": 0.45,
          },
        });
        map.addLayer({
          id: "tts-zones-outline",
          type: "line",
          source: "tts-zones",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "line-color": "#454842",
            "line-width": 1,
          },
        });
        map.addLayer({
          id: "tts-hazards-fill",
          type: "fill",
          source: "tts-hazards",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": "#ff6038",
            "fill-opacity": 0.16,
          },
        });
        map.addLayer({
          id: "tts-hazards-point",
          type: "circle",
          source: "tts-hazards",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 34,
            "circle-color": "#ff6038",
            "circle-opacity": 0.12,
            "circle-stroke-color": "#ff6038",
            "circle-stroke-width": 1.25,
            "circle-stroke-opacity": 0.65,
          },
        });
        map.addLayer({
          id: "tts-roads-line",
          type: "line",
          source: "tts-roads",
          filter: [
            "all",
            ["!=", ["get", "blocked"], true],
            ["!=", ["get", "scheduled"], true],
          ],
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "congested"], true],
              "#93968e",
              "#3b3e39",
            ],
            "line-width": [
              "case",
              ["==", ["get", "congested"], true],
              2.2,
              1.6,
            ],
          },
        });
        map.addLayer({
          id: "tts-roads-blocked",
          type: "line",
          source: "tts-roads",
          filter: [
            "any",
            ["==", ["get", "blocked"], true],
            ["==", ["get", "scheduled"], true],
          ],
          paint: {
            "line-color": "#ff6038",
            "line-width": [
              "case",
              ["==", ["get", "blocked"], true],
              3,
              2.4,
            ],
            "line-dasharray": [3, 2],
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
              "#ff6038",
              ["==", ["get", "primary"], true],
              "#86c99b",
              "#525852",
            ],
            "line-width": [
              "case",
              ["==", ["get", "primary"], true],
              3.5,
              1.8,
            ],
            "line-opacity": [
              "case",
              ["==", ["get", "primary"], true],
              0.95,
              0.55,
            ],
          },
        });
        map.addLayer({
          id: "tts-junctions-point",
          type: "circle",
          source: "tts-junctions",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "highlighted"], true],
              7.5,
              5,
            ],
            "circle-color": "#111211",
            "circle-stroke-color": "#f2f1eb",
            "circle-stroke-width": 1.5,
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
              10,
              7,
            ],
            "circle-color": "#111211",
            "circle-stroke-color": [
              "case",
              ["==", ["get", "infeasible"], true],
              "#ff6038",
              ["==", ["get", "highlighted"], true],
              "#86c99b",
              "#f2f1eb",
            ],
            "circle-stroke-width": 2,
          },
        });
        map.addLayer({
          id: "tts-shelters-ring",
          type: "circle",
          source: "tts-shelters",
          paint: {
            "circle-radius": [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "utilization_pct"], 0],
              0,
              13,
              100,
              21,
            ],
            "circle-color": "transparent",
            "circle-stroke-color": [
              "case",
              [">=", ["coalesce", ["get", "utilization_pct"], 0], 95],
              "#ff6038",
              "#86c99b",
            ],
            "circle-stroke-width": 1.75,
            "circle-stroke-opacity": 0.85,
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
              9,
              6.5,
            ],
            "circle-color": "#111211",
            "circle-stroke-color": "#86c99b",
            "circle-stroke-width": 2,
          },
        });

        const interactiveLayers = [
          "tts-zones-point",
          "tts-junctions-point",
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
        map.on("click", "tts-junctions-point", (ev) => {
          const id = ev.features?.[0]?.properties?.id;
          if (typeof id === "string") {
            selectFeatureRef.current?.("junction", id);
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
        map.on("click", "tts-roads-blocked", (ev) => {
          const props = ev.features?.[0]?.properties;
          if (typeof props?.id === "string") {
            selectFeatureRef.current?.("road", props.id, Boolean(props.blocked));
          }
        });

        const getFitPadding = () => {
          if (!fullBleed) return 36;
          const h = containerRef.current?.clientHeight ?? 600;
          return h < 420
            ? { top: 56, right: 32, bottom: 32, left: 32 }
            : { top: 80, right: 68, bottom: 185, left: 68 };
        };
        const fit = () => {
          if (disposed) return;
          map.resize();
          map.fitBounds(
            [
              [bounds.minLon, bounds.minLat],
              [bounds.maxLon, bounds.maxLat],
            ],
            { padding: getFitPadding(), animate: false }
          );
          baseZoomRef.current = map.getZoom();
        };
        fit();
        if (typeof requestAnimationFrame !== "undefined") {
          requestAnimationFrame(fit);
        }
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
        resizeObserver?.disconnect();
        map.remove();
        mapRef.current = null;
      };
    } catch {
      resizeObserver?.disconnect();
      onWebGLUnsupported();
      return undefined;
    }
  }, [
    bounds.minLon,
    bounds.maxLon,
    bounds.minLat,
    bounds.maxLat,
    fullBleed,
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
    updateSource("tts-junctions", junctionsGeoJson);
    updateSource("tts-roads", roadsGeoJson);
    updateSource("tts-routes", routesGeoJson);
    updateSource("tts-hazards", hazardsGeoJson);
    updateSource("tts-shelters", sheltersGeoJson);
  }, [
    mapReady,
    zonesGeoJson,
    junctionsGeoJson,
    roadsGeoJson,
    routesGeoJson,
    hazardsGeoJson,
    sheltersGeoJson,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !mapReady) return;
    if (zoomScale === 1) {
      map.resize();
      const pad = !fullBleed
        ? 36
        : el && el.clientHeight < 420
          ? { top: 56, right: 32, bottom: 32, left: 32 }
          : { top: 80, right: 68, bottom: 185, left: 68 };
      map.fitBounds(
        [
          [bounds.minLon, bounds.minLat],
          [bounds.maxLon, bounds.maxLat],
        ],
        {
          padding: pad,
          animate: false,
        }
      );
      baseZoomRef.current = map.getZoom();
      return;
    }
    const baseZoom = baseZoomRef.current ?? map.getZoom();
    map.setZoom(Math.max(1, baseZoom + Math.log2(zoomScale)));
  }, [bounds, zoomScale, mapReady, fullBleed]);

  return (
    <div
      ref={containerRef}
      role="region"
      aria-label={ariaLabel}
      data-testid="maplibre-vector-canvas"
      style={
        fullBleed
          ? {
              width: "100%",
              height: "100%",
              overflow: "hidden",
            }
          : {
              width: "100%",
              height: "440px",
              border: "1px solid var(--tts-border-strong)",
              borderRadius: "var(--tts-radius-sm)",
              overflow: "hidden",
            }
      }
    />
  );
}
