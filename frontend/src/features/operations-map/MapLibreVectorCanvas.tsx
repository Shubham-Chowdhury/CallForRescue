import "maplibre-gl/dist/maplibre-gl.css";
import {
  Map as MapLibreMap,
  setWorkerUrl,
  type GeoJSONSource,
} from "maplibre-gl";
import maplibreWorkerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import { useEffect, useRef, useState } from "react";
import {
  createOfflineFallbackStyle,
  createOpenFreeMapCarbonStyle,
  createOpenFreeMapWarmLightStyle,
  type BasemapTheme,
} from "./osmVectorStyle";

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

export interface MapAnnotation {
  id: string;
  kind: "zone" | "shelter" | "corridor-time" | "blocked" | "scheduled";
  lon: number;
  lat: number;
  indexLabel?: string;
  title: string;
  subtitle?: string;
  secondary?: string;
  tone?: "neutral" | "safe" | "orange" | "amber";
  offsetX?: number;
  offsetY?: number;
}

interface ProjectedAnnotation extends MapAnnotation {
  x: number;
  y: number;
  visible: boolean;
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
  contextGeoJson?: GeoJsonFeatureCollection;
  annotations?: MapAnnotation[];
  zoomScale: number;
  onWebGLUnsupported: () => void;
  onSelectFeature?: (
    kind: "zone" | "shelter" | "road" | "junction",
    id: string,
    blocked?: boolean
  ) => void;
  fullBleed?: boolean;
  basemapTheme?: BasemapTheme;
  compactHeight?: number;
  fitPaddingOverride?: { top: number; right: number; bottom: number; left: number };
  ariaLabel: string;
}

function resolveBasemapStyle(
  useOnlineOsm: boolean,
  theme: BasemapTheme
) {
  if (!useOnlineOsm) {
    return createOfflineFallbackStyle(theme);
  }
  return theme === "warm-light"
    ? createOpenFreeMapWarmLightStyle()
    : createOpenFreeMapCarbonStyle();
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

function buildCartographicGraticule(bounds: {
  minLon: number;
  maxLon: number;
  minLat: number;
  maxLat: number;
}): GeoJsonFeatureCollection {
  const padLon = Math.max(0.08, (bounds.maxLon - bounds.minLon) * 0.85);
  const padLat = Math.max(0.08, (bounds.maxLat - bounds.minLat) * 0.85);
  const minLon = Math.floor((bounds.minLon - padLon) * 100) / 100;
  const maxLon = Math.ceil((bounds.maxLon + padLon) * 100) / 100;
  const minLat = Math.floor((bounds.minLat - padLat) * 100) / 100;
  const maxLat = Math.ceil((bounds.maxLat + padLat) * 100) / 100;

  const features: GeoJsonFeatureCollection["features"] = [];
  const step = 0.01;

  for (let lon = minLon; lon <= maxLon + 1e-6; lon = Number((lon + step).toFixed(4))) {
    const major = Math.abs(Math.round(lon * 50) - lon * 50) < 0.05;
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [lon, minLat],
          [lon, maxLat],
        ],
      },
      properties: { major },
    });
  }

  for (let lat = minLat; lat <= maxLat + 1e-6; lat = Number((lat + step).toFixed(4))) {
    const major = Math.abs(Math.round(lat * 50) - lat * 50) < 0.05;
    features.push({
      type: "Feature",
      geometry: {
        type: "LineString",
        coordinates: [
          [minLon, lat],
          [maxLon, lat],
        ],
      },
      properties: { major },
    });
  }

  // Scenario operational bounding frame (mathematical extent, not invented geography)
  features.push({
    type: "Feature",
    geometry: {
      type: "LineString",
      coordinates: [
        [bounds.minLon, bounds.minLat],
        [bounds.maxLon, bounds.minLat],
        [bounds.maxLon, bounds.maxLat],
        [bounds.minLon, bounds.maxLat],
        [bounds.minLon, bounds.minLat],
      ],
    },
    properties: { major: true, frame: true },
  });

  return { type: "FeatureCollection", features };
}

function buildClosureMidpoints(
  roadsGeoJson: GeoJsonFeatureCollection
): GeoJsonFeatureCollection {
  const features: GeoJsonFeatureCollection["features"] = [];
  for (const f of roadsGeoJson.features) {
    if (f.geometry.type !== "LineString") continue;
    const blocked = f.properties.blocked === true;
    const scheduled = f.properties.scheduled === true;
    if (!blocked && !scheduled) continue;
    const coords = f.geometry.coordinates as number[][];
    if (!coords || coords.length < 2) continue;
    const midIdx = Math.floor(coords.length / 2);
    const pt =
      coords.length % 2 === 1
        ? coords[midIdx]
        : [
            (coords[midIdx - 1][0] + coords[midIdx][0]) / 2,
            (coords[midIdx - 1][1] + coords[midIdx][1]) / 2,
          ];
    features.push({
      type: "Feature",
      geometry: { type: "Point", coordinates: pt },
      properties: {
        id: f.properties.id ?? "",
        blocked,
        scheduled: !blocked && scheduled,
      },
    });
  }
  return { type: "FeatureCollection", features };
}

function registerProceduralImages(map: MapLibreMap): void {
  const addCanvasImage = (
    name: string,
    width: number,
    height: number,
    draw: (ctx: CanvasRenderingContext2D) => void
  ) => {
    if (map.hasImage(name)) return;
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    draw(ctx);
    const imgData = ctx.getImageData(0, 0, width, height);
    map.addImage(name, {
      width,
      height,
      data: imgData.data,
    });
  };

  // 1. Diagonal 45° hatching pattern for high-risk / infeasible zones (Signal Orange)
  addCanvasImage("tts-hatch-orange", 16, 16, (ctx) => {
    ctx.fillStyle = "rgba(255, 96, 56, 0.11)";
    ctx.fillRect(0, 0, 16, 16);
    ctx.strokeStyle = "rgba(255, 96, 56, 0.36)";
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-4, 16);
    ctx.lineTo(16, -4);
    ctx.moveTo(4, 20);
    ctx.lineTo(20, 4);
    ctx.stroke();
  });

  // 2. Diagonal 45° hatching pattern for feasible operational zones (Muted Graphite/Grey)
  addCanvasImage("tts-hatch-neutral", 16, 16, (ctx) => {
    ctx.fillStyle = "rgba(32, 34, 31, 0.42)";
    ctx.fillRect(0, 0, 16, 16);
    ctx.strokeStyle = "rgba(147, 150, 142, 0.24)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-4, 16);
    ctx.lineTo(16, -4);
    ctx.moveTo(4, 20);
    ctx.lineTo(20, 4);
    ctx.stroke();
  });

  // 3. Directional chevron (>>) for active evacuation corridors (Safe Green)
  addCanvasImage("tts-chevron-green", 22, 16, (ctx) => {
    ctx.strokeStyle = "#111211";
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(5, 3);
    ctx.lineTo(11, 8);
    ctx.lineTo(5, 13);
    ctx.moveTo(11, 3);
    ctx.lineTo(17, 8);
    ctx.lineTo(11, 13);
    ctx.stroke();

    ctx.strokeStyle = "#86c99b";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(5, 3);
    ctx.lineTo(11, 8);
    ctx.lineTo(5, 13);
    ctx.moveTo(11, 3);
    ctx.lineTo(17, 8);
    ctx.lineTo(11, 13);
    ctx.stroke();
  });

  // 4. Immediate road blockage marker (Signal Orange X)
  addCanvasImage("tts-blocked-x", 24, 24, (ctx) => {
    ctx.fillStyle = "#111211";
    ctx.beginPath();
    ctx.arc(12, 12, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#ff6038";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.strokeStyle = "#ff6038";
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(7.5, 7.5);
    ctx.lineTo(16.5, 16.5);
    ctx.moveTo(16.5, 7.5);
    ctx.lineTo(7.5, 16.5);
    ctx.stroke();
  });

  // 5. Scheduled closure marker (Amber clock diamond)
  addCanvasImage("tts-scheduled-clock", 24, 24, (ctx) => {
    ctx.fillStyle = "#111211";
    ctx.beginPath();
    ctx.arc(12, 12, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.strokeStyle = "#f59e0b";
    ctx.lineWidth = 1.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(12, 6.5);
    ctx.lineTo(12, 12);
    ctx.lineTo(15.5, 14);
    ctx.stroke();
  });

  // 6. Architectural shelter silhouette icon (Warm White / Safe Green)
  addCanvasImage("tts-shelter-icon", 32, 32, (ctx) => {
    ctx.strokeStyle = "#f2f1eb";
    ctx.lineWidth = 1.6;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    // Pitched roof
    ctx.beginPath();
    ctx.moveTo(6, 15);
    ctx.lineTo(16, 8);
    ctx.lineTo(26, 15);
    ctx.stroke();
    // Building body
    ctx.strokeRect(8.5, 15, 15, 9);
    // Entry bay
    ctx.strokeStyle = "#86c99b";
    ctx.strokeRect(13.5, 18.5, 5, 5.5);
  });
}

/**
 * Offline-safe MapLibre GL JS cartographic renderer (`ADR-008`, `C14`, `UI-01`).
 * - Uses bundled Vite worker URL (`maplibre-gl-worker.mjs?url`) so offline PWA builds
 *   never attempt external tile, glyph, or worker network requests.
 * - Renders mathematical WGS84 graticule, hatched schematic operational zone envelopes
 *   derived from authoritative `impact_radius_km`, exact road segment LineStrings with
 *   distinct immediate-blockage vs scheduled-closure styles, directional corridor chevrons,
 *   outlined architectural shelter capacity rings, and projected editorial map labels.
 */
export function MapLibreVectorCanvas({
  bounds,
  zonesGeoJson,
  junctionsGeoJson = EMPTY_COLLECTION,
  roadsGeoJson,
  routesGeoJson,
  hazardsGeoJson,
  sheltersGeoJson,
  contextGeoJson = EMPTY_COLLECTION,
  annotations = [],
  zoomScale,
  onWebGLUnsupported,
  onSelectFeature,
  fullBleed = false,
  basemapTheme = "carbon",
  compactHeight,
  fitPaddingOverride,
  ariaLabel,
}: MapLibreVectorCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const baseZoomRef = useRef<number | null>(null);
  const selectFeatureRef = useRef(onSelectFeature);
  const annotationsRef = useRef<MapAnnotation[]>(annotations);
  const [mapReady, setMapReady] = useState(false);
  const [useOnlineOsm, setUseOnlineOsm] = useState<boolean>(
    () => typeof navigator === "undefined" || navigator.onLine !== false
  );
  const [projectedLabels, setProjectedLabels] = useState<ProjectedAnnotation[]>(
    []
  );

  useEffect(() => {
    const handleOffline = () => setUseOnlineOsm(false);
    const handleOnline = () => setUseOnlineOsm(true);
    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, []);

  useEffect(() => {
    selectFeatureRef.current = onSelectFeature;
  }, [onSelectFeature]);

  useEffect(() => {
    annotationsRef.current = annotations;
    const map = mapRef.current;
    const el = containerRef.current;
    if (!map || !el || !mapReady) return;
    const w = el.clientWidth;
    const h = el.clientHeight;
    setProjectedLabels(
      annotations.map((a) => {
        const pt = map.project([a.lon, a.lat]);
        const x = pt.x + (a.offsetX ?? 0);
        const y = pt.y + (a.offsetY ?? 0);
        return {
          ...a,
          x,
          y,
          visible: x >= -40 && x <= w + 40 && y >= -30 && y <= h + 30,
        };
      })
    );
  }, [annotations, mapReady]);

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
      const map = new MapLibreMap({
        container,
        style: resolveBasemapStyle(useOnlineOsm, basemapTheme),
        center: [
          (bounds.minLon + bounds.maxLon) / 2,
          (bounds.minLat + bounds.maxLat) / 2,
        ],
        zoom: 11.2,
        attributionControl: false,
      });
      mapRef.current = map;

      const projectAll = () => {
        if (disposed || !containerRef.current) return;
        const w = containerRef.current.clientWidth;
        const h = containerRef.current.clientHeight;
        const list = annotationsRef.current;
        if (list.length === 0) {
          setProjectedLabels((prev) => (prev.length === 0 ? prev : []));
          return;
        }
        setProjectedLabels(
          list.map((a) => {
            const pt = map.project([a.lon, a.lat]);
            const x = pt.x + (a.offsetX ?? 0);
            const y = pt.y + (a.offsetY ?? 0);
            return {
              ...a,
              x,
              y,
              visible: x >= -40 && x <= w + 40 && y >= -30 && y <= h + 30,
            };
          })
        );
      };

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => {
          if (!disposed) {
            map.resize();
            projectAll();
          }
        });
        resizeObserver.observe(container);
      }

      map.on("load", () => {
        if (disposed) return;

        registerProceduralImages(map);

        map.addSource("tts-graticule", {
          type: "geojson",
          data: buildCartographicGraticule(bounds) as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-context", {
          type: "geojson",
          data: contextGeoJson as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-zones", {
          type: "geojson",
          data: zonesGeoJson as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-junctions", {
          type: "geojson",
          data: junctionsGeoJson as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-roads", {
          type: "geojson",
          data: roadsGeoJson as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-closure-markers", {
          type: "geojson",
          data: buildClosureMidpoints(roadsGeoJson) as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-routes", {
          type: "geojson",
          data: routesGeoJson as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-hazards", {
          type: "geojson",
          data: hazardsGeoJson as unknown as GeoJSON.FeatureCollection,
        });
        map.addSource("tts-shelters", {
          type: "geojson",
          data: sheltersGeoJson as unknown as GeoJSON.FeatureCollection,
        });

        // 1. Mathematical WGS84 graticule (full opacity offline; ultra-subtle over live OSM)
        const graticuleOpacity = useOnlineOsm ? 0.2 : 1.0;
        map.addLayer({
          id: "tts-graticule-minor",
          type: "line",
          source: "tts-graticule",
          filter: ["==", ["get", "major"], false],
          paint: {
            "line-color": basemapTheme === "warm-light" ? "#d5d2c7" : "#181a17",
            "line-width": 0.7,
            "line-opacity": graticuleOpacity,
          },
        });
        map.addLayer({
          id: "tts-graticule-major",
          type: "line",
          source: "tts-graticule",
          filter: ["==", ["get", "major"], true],
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "frame"], true],
              basemapTheme === "warm-light"
                ? "rgba(17, 18, 17, 0.22)"
                : "rgba(147, 150, 142, 0.28)",
              basemapTheme === "warm-light" ? "#cbc8bc" : "#222521",
            ],
            "line-width": [
              "case",
              ["==", ["get", "frame"], true],
              1.1,
              0.9,
            ],
            "line-opacity": [
              "case",
              ["==", ["get", "frame"], true],
              0.85,
              graticuleOpacity,
            ],
            "line-dasharray": [
              "case",
              ["==", ["get", "frame"], true],
              ["literal", [4, 4]],
              ["literal", [1, 0]],
            ],
          },
        });

        // 1b. Contextual Geography Layers (HO-PRD-011, strictly non-routable, visually subordinate to operational routes)
        map.addLayer({
          id: "tts-ctx-river-fill",
          type: "fill",
          source: "tts-context",
          filter: ["==", ["get", "layer"], "river_geometry"],
          paint: {
            "fill-color": "#090c0c",
            "fill-opacity": 0.92,
          },
        });
        map.addLayer({
          id: "tts-ctx-river-outline",
          type: "line",
          source: "tts-context",
          filter: ["==", ["get", "layer"], "river_geometry"],
          paint: {
            "line-color": "rgba(116, 146, 152, 0.32)",
            "line-width": 1.1,
          },
        });
        map.addLayer({
          id: "tts-ctx-contours",
          type: "line",
          source: "tts-context",
          filter: ["==", ["get", "layer"], "terrain_contour"],
          paint: {
            "line-color": "rgba(147, 150, 142, 0.22)",
            "line-width": 0.9,
            "line-dasharray": [4, 3],
          },
        });
        map.addLayer({
          id: "tts-ctx-settlements-fill",
          type: "fill",
          source: "tts-context",
          filter: ["==", ["get", "layer"], "settlement_boundary"],
          paint: {
            "fill-color": "#262925",
            "fill-opacity": 0.55,
          },
        });
        map.addLayer({
          id: "tts-ctx-settlements-outline",
          type: "line",
          source: "tts-context",
          filter: ["==", ["get", "layer"], "settlement_boundary"],
          paint: {
            "line-color": "rgba(242, 241, 235, 0.22)",
            "line-width": 0.9,
          },
        });
        map.addLayer({
          id: "tts-ctx-local-roads",
          type: "line",
          source: "tts-context",
          filter: ["==", ["get", "layer"], "contextual_road"],
          paint: {
            "line-color": "rgba(147, 150, 142, 0.28)",
            "line-width": 1.05,
            "line-dasharray": [1.5, 2.5],
          },
        });

        // 2. Hatched operational zone envelopes (derived from authoritative impact_radius_km)
        map.addLayer({
          id: "tts-hazards-hatch-neutral",
          type: "fill",
          source: "tts-hazards",
          filter: [
            "all",
            ["==", ["geometry-type"], "Polygon"],
            ["!=", ["get", "highRisk"], true],
          ],
          paint: {
            "fill-pattern": "tts-hatch-neutral",
            "fill-opacity": 0.92,
          },
        });
        map.addLayer({
          id: "tts-hazards-hatch-orange",
          type: "fill",
          source: "tts-hazards",
          filter: [
            "all",
            ["==", ["geometry-type"], "Polygon"],
            ["==", ["get", "highRisk"], true],
          ],
          paint: {
            "fill-pattern": "tts-hatch-orange",
            "fill-opacity": 0.95,
          },
        });
        map.addLayer({
          id: "tts-hazards-outline",
          type: "line",
          source: "tts-hazards",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "highRisk"], true],
              "#ff6038",
              "rgba(147, 150, 142, 0.45)",
            ],
            "line-width": [
              "case",
              ["==", ["get", "highRisk"], true],
              1.6,
              1.0,
            ],
            "line-opacity": 0.9,
          },
        });

        // 3. Explicit Polygon zones (when provided by OperationalMap / GeoJSON)
        map.addLayer({
          id: "tts-zones-fill",
          type: "fill",
          source: "tts-zones",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": "#20221f",
            "fill-opacity": 0.52,
          },
        });
        map.addLayer({
          id: "tts-zones-outline",
          type: "line",
          source: "tts-zones",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "infeasible"], true],
              "#ff6038",
              "#525650",
            ],
            "line-width": 1.4,
          },
        });

        // 4. Road network base (authoritative segment LineStrings)
        map.addLayer({
          id: "tts-roads-casing",
          type: "line",
          source: "tts-roads",
          paint: {
            "line-color": "#0b0c0b",
            "line-width": 5.5,
            "line-opacity": 0.75,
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
              "#4b4f48",
            ],
            "line-width": [
              "case",
              ["==", ["get", "congested"], true],
              2.6,
              1.8,
            ],
            "line-opacity": 0.88,
          },
        });

        // 5. Scheduled road closures (distinct amber dotted-dash)
        map.addLayer({
          id: "tts-roads-scheduled-glow",
          type: "line",
          source: "tts-roads",
          filter: [
            "all",
            ["!=", ["get", "blocked"], true],
            ["==", ["get", "scheduled"], true],
          ],
          paint: {
            "line-color": "#f59e0b",
            "line-width": 7,
            "line-opacity": 0.16,
          },
        });
        map.addLayer({
          id: "tts-roads-scheduled",
          type: "line",
          source: "tts-roads",
          filter: [
            "all",
            ["!=", ["get", "blocked"], true],
            ["==", ["get", "scheduled"], true],
          ],
          paint: {
            "line-color": "#f59e0b",
            "line-width": 3,
            "line-dasharray": [1.4, 1.8],
            "line-opacity": 0.95,
          },
        });

        // 6. Immediately blocked roads (bold Signal Orange dashed)
        map.addLayer({
          id: "tts-roads-blocked-glow",
          type: "line",
          source: "tts-roads",
          filter: ["==", ["get", "blocked"], true],
          paint: {
            "line-color": "#ff6038",
            "line-width": 8,
            "line-opacity": 0.2,
          },
        });
        map.addLayer({
          id: "tts-roads-blocked",
          type: "line",
          source: "tts-roads",
          filter: ["==", ["get", "blocked"], true],
          paint: {
            "line-color": "#ff6038",
            "line-width": 3.4,
            "line-dasharray": [2.6, 2.0],
            "line-opacity": 0.98,
          },
        });

        // 7. Recommended evacuation corridors (Safe Green glow + line + directional chevrons)
        const primaryRouteColor =
          basemapTheme === "warm-light" ? "#1c643a" : "#86c99b";
        map.addLayer({
          id: "tts-routes-glow",
          type: "line",
          source: "tts-routes",
          filter: ["==", ["get", "primary"], true],
          paint: {
            "line-color": primaryRouteColor,
            "line-width": 10,
            "line-opacity": basemapTheme === "warm-light" ? 0.22 : 0.16,
          },
        });
        map.addLayer({
          id: "tts-routes-line",
          type: "line",
          source: "tts-routes",
          layout: {
            "line-cap": "round",
            "line-join": "round",
          },
          paint: {
            "line-color": [
              "case",
              ["==", ["get", "primary"], true],
              primaryRouteColor,
              "#525650",
            ],
            "line-width": [
              "case",
              ["==", ["get", "primary"], true],
              basemapTheme === "warm-light" ? 4.4 : 3.6,
              1.6,
            ],
            "line-opacity": [
              "case",
              ["==", ["get", "primary"], true],
              0.96,
              0.48,
            ],
          },
        });
        map.addLayer({
          id: "tts-routes-chevrons",
          type: "symbol",
          source: "tts-routes",
          filter: ["==", ["get", "primary"], true],
          layout: {
            "symbol-placement": "line",
            "symbol-spacing": 58,
            "icon-image": "tts-chevron-green",
            "icon-size": 0.92,
            "icon-rotation-alignment": "map",
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // 8. Midpoint blockage & scheduled-closure icons
        map.addLayer({
          id: "tts-closure-blocked-icon",
          type: "symbol",
          source: "tts-closure-markers",
          filter: ["==", ["get", "blocked"], true],
          layout: {
            "icon-image": "tts-blocked-x",
            "icon-size": 0.95,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });
        map.addLayer({
          id: "tts-closure-scheduled-icon",
          type: "symbol",
          source: "tts-closure-markers",
          filter: ["==", ["get", "scheduled"], true],
          layout: {
            "icon-image": "tts-scheduled-clock",
            "icon-size": 0.95,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // 9. Junctions & Zone Centroids
        map.addLayer({
          id: "tts-junctions-point",
          type: "circle",
          source: "tts-junctions",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "highlighted"], true],
              7,
              4.5,
            ],
            "circle-color": "#111211",
            "circle-stroke-color": "#f2f1eb",
            "circle-stroke-width": 1.6,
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
              9,
              6.5,
            ],
            "circle-color": "#111211",
            "circle-stroke-color": [
              "case",
              ["==", ["get", "infeasible"], true],
              "#ff6038",
              "#f2f1eb",
            ],
            "circle-stroke-width": 2,
          },
        });

        // 10. Outlined shelter symbols with capacity rings & architectural icon
        map.addLayer({
          id: "tts-shelters-halo",
          type: "circle",
          source: "tts-shelters",
          paint: {
            "circle-radius": 30,
            "circle-color": [
              "case",
              [">=", ["coalesce", ["get", "utilization_pct"], 0], 98],
              "#ff6038",
              "#86c99b",
            ],
            "circle-opacity": 0.12,
          },
        });
        map.addLayer({
          id: "tts-shelters-ring",
          type: "circle",
          source: "tts-shelters",
          paint: {
            "circle-radius": 22,
            "circle-color": "#111211",
            "circle-opacity": 0.94,
            "circle-stroke-color": [
              "case",
              [">=", ["coalesce", ["get", "utilization_pct"], 0], 98],
              "#ff6038",
              "#86c99b",
            ],
            "circle-stroke-width": 2.2,
          },
        });
        map.addLayer({
          id: "tts-shelters-icon",
          type: "symbol",
          source: "tts-shelters",
          layout: {
            "icon-image": "tts-shelter-icon",
            "icon-size": 0.88,
            "icon-allow-overlap": true,
            "icon-ignore-placement": true,
          },
        });

        // Interactive click handlers
        const interactiveLayers: Array<{
          layer: string;
          kind: "zone" | "shelter" | "road" | "junction";
        }> = [
          { layer: "tts-zones-point", kind: "zone" },
          { layer: "tts-zones-fill", kind: "zone" },
          { layer: "tts-shelters-ring", kind: "shelter" },
          { layer: "tts-shelters-icon", kind: "shelter" },
          { layer: "tts-roads-line", kind: "road" },
          { layer: "tts-roads-blocked", kind: "road" },
          { layer: "tts-roads-scheduled", kind: "road" },
          { layer: "tts-junctions-point", kind: "junction" },
        ];
        for (const entry of interactiveLayers) {
          map.on("mouseenter", entry.layer, () => {
            map.getCanvas().style.cursor = "pointer";
          });
          map.on("mouseleave", entry.layer, () => {
            map.getCanvas().style.cursor = "";
          });
          map.on("click", entry.layer, (evt) => {
            const feature = evt.features?.[0];
            const id = feature?.properties?.id;
            const blocked = feature?.properties?.blocked === true;
            if (typeof id === "string" && selectFeatureRef.current) {
              selectFeatureRef.current(entry.kind, id, blocked);
            }
          });
        }

        const getFitPadding = () => {
          if (fitPaddingOverride) return fitPaddingOverride;
          if (!fullBleed) return 40;
          const h = containerRef.current?.clientHeight ?? 680;
          const w = containerRef.current?.clientWidth ?? 1100;
          if (h < 420) {
            return { top: 48, right: 32, bottom: 32, left: 32 };
          }
          return {
            top: 88,
            right: Math.min(180, Math.round(w * 0.15)),
            bottom: 215,
            left: Math.min(165, Math.round(w * 0.14)),
          };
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
          projectAll();
        };

        map.on("move", projectAll);
        map.on("zoom", projectAll);
        map.on("render", projectAll);

        fit();
        if (typeof requestAnimationFrame !== "undefined") {
          requestAnimationFrame(fit);
        }
        setMapReady(true);
      });

      map.on("error", (evt) => {
        if (disposed) return;
        const errMsg = String(
          (evt as { error?: { message?: string } })?.error?.message ?? ""
        ).toLowerCase();
        // Gracefully fall back to bundled offline vector base if OpenFreeMap tiles are unreachable
        if (useOnlineOsm) {
          setUseOnlineOsm(false);
          return;
        }
        if (errMsg.includes("webgl") || errMsg.includes("context")) {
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
    basemapTheme,
    useOnlineOsm,
    onWebGLUnsupported,
  ]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const updateSource = (id: string, data: GeoJsonFeatureCollection) => {
      const src = map.getSource(id) as GeoJSONSource | undefined;
      src?.setData(data as unknown as Parameters<GeoJSONSource["setData"]>[0]);
    };
    updateSource("tts-context", contextGeoJson);
    updateSource("tts-zones", zonesGeoJson);
    updateSource("tts-junctions", junctionsGeoJson);
    updateSource("tts-roads", roadsGeoJson);
    updateSource("tts-closure-markers", buildClosureMidpoints(roadsGeoJson));
    updateSource("tts-routes", routesGeoJson);
    updateSource("tts-hazards", hazardsGeoJson);
    updateSource("tts-shelters", sheltersGeoJson);
  }, [
    mapReady,
    contextGeoJson,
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
      const h = el?.clientHeight ?? 680;
      const w = el?.clientWidth ?? 1100;
      const pad = fitPaddingOverride
        ? fitPaddingOverride
        : !fullBleed
          ? 40
          : h < 420
            ? { top: 48, right: 32, bottom: 32, left: 32 }
            : {
                top: 88,
                right: Math.min(180, Math.round(w * 0.15)),
                bottom: 215,
                left: Math.min(165, Math.round(w * 0.14)),
              };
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
      style={
        fullBleed
          ? {
              position: "relative",
              width: "100%",
              height: "100%",
              overflow: "hidden",
            }
          : {
              position: "relative",
              width: "100%",
              height: compactHeight ? `${compactHeight}px` : "440px",
              border: "1px solid var(--tts-border-strong)",
              borderRadius: "var(--tts-radius-sm)",
              overflow: "hidden",
            }
      }
    >
      <div
        ref={containerRef}
        role="region"
        aria-label={ariaLabel}
        data-testid="maplibre-vector-canvas"
        style={{ width: "100%", height: "100%" }}
      />

      {/* OpenStreetMap Attribution & Synthetic Operational Overlay Disclosure */}
      <div
        aria-label="Map attribution and overlay provenance"
        style={{
          position: "absolute",
          right: fullBleed ? "0.9rem" : "0.6rem",
          ...(fullBleed && !fitPaddingOverride
            ? { top: "3.45rem" }
            : { bottom: "0.5rem" }),
          zIndex: 16,
          padding: "0.18rem 0.48rem",
          background:
            basemapTheme === "warm-light"
              ? "rgba(242, 241, 235, 0.9)"
              : "rgba(17, 18, 17, 0.86)",
          border:
            basemapTheme === "warm-light"
              ? "1px solid rgba(17, 18, 17, 0.18)"
              : "1px solid rgba(242, 241, 235, 0.16)",
          color:
            basemapTheme === "warm-light" ? "#343631" : "var(--tts-muted-grey)",
          fontFamily: "var(--tts-font-mono)",
          fontSize: "0.64rem",
          letterSpacing: "0.03em",
          pointerEvents: "auto",
        }}
      >
        {useOnlineOsm ? (
          <>
            &copy;{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noreferrer"
              style={{ color: "inherit", textDecoration: "underline" }}
            >
              OpenStreetMap
            </a>{" "}
            contributors &middot; OpenFreeMap &middot; Synthetic operational
            overlay (not snapped to OSM roads)
          </>
        ) : (
          "Bundled offline vector base · Synthetic operational overlay"
        )}
      </div>

      {/* Projected Contextual Cartographic Labels (100% Offline, synchronized to MapLibre camera) */}
      {projectedLabels.length > 0 ? (
        <div
          className="tts-map-annotations"
          aria-label="Map cartographic labels"
        >
          {projectedLabels
            .filter((item) => item.visible)
            .map((item) => {
              if (item.kind === "corridor-time") {
                return (
                  <div
                    key={item.id}
                    className="tts-map-pill"
                    style={{
                      transform: `translate3d(${Math.round(item.x)}px, ${Math.round(item.y)}px, 0) translate(-50%, -50%)`,
                    }}
                  >
                    <span className="tts-map-pill__dot" aria-hidden="true" />
                    <span>{item.title}</span>
                  </div>
                );
              }
              if (item.kind === "blocked" || item.kind === "scheduled") {
                return (
                  <div
                    key={item.id}
                    className={`tts-map-callout tts-map-callout--${item.kind}`}
                    style={{
                      transform: `translate3d(${Math.round(item.x)}px, ${Math.round(item.y)}px, 0) translate(16px, -50%)`,
                    }}
                  >
                    <span className="tts-map-callout__title">{item.title}</span>
                    {item.subtitle ? (
                      <span className="tts-map-callout__sub">
                        {item.subtitle}
                      </span>
                    ) : null}
                  </div>
                );
              }
              return (
                <div
                  key={item.id}
                  className={`tts-map-label tts-map-label--${item.kind} tts-map-label--${item.tone ?? "neutral"}`}
                  style={{
                    transform: `translate3d(${Math.round(item.x)}px, ${Math.round(item.y)}px, 0)`,
                  }}
                >
                  {item.indexLabel ? (
                    <span className="tts-map-label__index">
                      {item.indexLabel}
                    </span>
                  ) : null}
                  <span className="tts-map-label__title">{item.title}</span>
                  {item.subtitle ? (
                    <span className="tts-map-label__sub">{item.subtitle}</span>
                  ) : null}
                  {item.secondary ? (
                    <span className="tts-map-label__sec">{item.secondary}</span>
                  ) : null}
                </div>
              );
            })}
        </div>
      ) : null}
    </div>
  );
}
