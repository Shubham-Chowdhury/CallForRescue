import type { StyleSpecification } from "maplibre-gl";

export const OPENFREEMAP_PLANET_URL = "https://tiles.openfreemap.org/planet";
export const OPENFREEMAP_GLYPHS_URL =
  "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";

export type BasemapTheme = "carbon" | "warm-light";

/**
 * Bundled 100% offline vector style fallback (zero external network fetches).
 * Automatically used when `navigator.onLine === false` or when OpenFreeMap tiles
 * are unreachable.
 */
export function createOfflineFallbackStyle(
  theme: BasemapTheme = "carbon"
): StyleSpecification {
  return {
    version: 8,
    name:
      theme === "warm-light"
        ? "tts-warm-light-offline-fallback"
        : "tts-carbon-offline-fallback",
    sources: {},
    layers: [
      {
        id: "tts-bg",
        type: "background",
        paint: {
          "background-color": theme === "warm-light" ? "#f2f1eb" : "#111211",
        },
      },
    ],
  };
}

/**
 * Custom Swiss Editorial Carbon OpenStreetMap vector basemap powered by OpenFreeMap.
 * - Carbon background (`#111211`), Graphite land/buildings (`#1E201D`), dark rivers (`#090B0A`),
 *   muted grey local roads (`#2C2F2A`), subtle warm-grey major roads (`#52534D`), and minimal
 *   contextual place labels (`#7C8078`).
 * - Strictly contextual: OSM roads remain visually subordinate to CallForRescue's synthetic
 *   operational evacuation corridors (`#86C99B`) and blocked roads (`#FF6038`), and synthetic
 *   routes are never silently snapped onto OSM geometry.
 */
export function createOpenFreeMapCarbonStyle(): StyleSpecification {
  return {
    version: 8,
    name: "callforrescue-carbon-openfreemap",
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sources: {
      openmaptiles: {
        type: "vector",
        url: OPENFREEMAP_PLANET_URL,
        attribution: "© OpenStreetMap contributors · OpenFreeMap",
      },
    },
    layers: [
      {
        id: "tts-bg",
        type: "background",
        paint: {
          "background-color": "#111211",
        },
      },
      {
        id: "osm-landcover",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        paint: {
          "fill-color": "#161815",
          "fill-opacity": 0.72,
        },
      },
      {
        id: "osm-landuse",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landuse",
        paint: {
          "fill-color": "#191b18",
          "fill-opacity": 0.65,
        },
      },
      {
        id: "osm-park",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "park",
        paint: {
          "fill-color": "#171c18",
          "fill-opacity": 0.6,
        },
      },
      {
        id: "osm-water",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "water",
        paint: {
          "fill-color": "#090b0b",
          "fill-opacity": 0.96,
        },
      },
      {
        id: "osm-water-outline",
        type: "line",
        source: "openmaptiles",
        "source-layer": "water",
        paint: {
          "line-color": "rgba(116, 138, 136, 0.22)",
          "line-width": 0.8,
        },
      },
      {
        id: "osm-waterway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "waterway",
        paint: {
          "line-color": "#0b1010",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            0.8,
            13,
            2.4,
          ],
        },
      },
      {
        id: "osm-building-fill",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 12,
        paint: {
          "fill-color": "#20221f",
          "fill-opacity": 0.82,
        },
      },
      {
        id: "osm-building-outline",
        type: "line",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 13,
        paint: {
          "line-color": "#2d302c",
          "line-width": 0.6,
        },
      },
      {
        id: "osm-roads-local",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["minor", "service", "track", "path", "tertiary"]],
        ],
        paint: {
          "line-color": "#2c2f2a",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            9,
            0.5,
            13,
            1.2,
            16,
            2.2,
          ],
          "line-opacity": 0.78,
        },
      },
      {
        id: "osm-roads-major-casing",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["motorway", "trunk", "primary", "secondary"]],
        ],
        paint: {
          "line-color": "#0c0d0c",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            1.6,
            13,
            3.6,
          ],
          "line-opacity": 0.75,
        },
      },
      {
        id: "osm-roads-major",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["motorway", "trunk", "primary", "secondary"]],
        ],
        paint: {
          "line-color": "#55544d",
          "line-width": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            0.9,
            13,
            2.1,
            16,
            3.2,
          ],
          "line-opacity": 0.84,
        },
      },
      {
        id: "osm-boundary",
        type: "line",
        source: "openmaptiles",
        "source-layer": "boundary",
        paint: {
          "line-color": "rgba(147, 150, 142, 0.2)",
          "line-width": 0.8,
          "line-dasharray": [4, 3],
        },
      },
      {
        id: "osm-place-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["city", "town", "village", "suburb"]],
        ],
        layout: {
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": [
            "interpolate",
            ["linear"],
            ["zoom"],
            8,
            9.5,
            13,
            11.5,
          ],
          "text-transform": "uppercase",
          "text-letter-spacing": 0.1,
          "text-padding": 14,
        },
        paint: {
          "text-color": "rgba(147, 150, 142, 0.72)",
          "text-halo-color": "#111211",
          "text-halo-width": 1.6,
        },
      },
    ],
  };
}

/**
 * Custom Warm-White OpenStreetMap vector basemap for the CITIZEN mobile route preview.
 * High-legibility warm parchment (`#F2F1EB`), calm river water (`#D6DEE0`), subtle roads,
 * and deep forest-green operational corridor contrast (`#1C643A`).
 */
export function createOpenFreeMapWarmLightStyle(): StyleSpecification {
  return {
    version: 8,
    name: "callforrescue-warm-light-openfreemap",
    glyphs: OPENFREEMAP_GLYPHS_URL,
    sources: {
      openmaptiles: {
        type: "vector",
        url: OPENFREEMAP_PLANET_URL,
        attribution: "© OpenStreetMap contributors · OpenFreeMap",
      },
    },
    layers: [
      {
        id: "tts-bg",
        type: "background",
        paint: {
          "background-color": "#f2f1eb",
        },
      },
      {
        id: "osm-landcover",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "landcover",
        paint: {
          "fill-color": "#eae8df",
          "fill-opacity": 0.7,
        },
      },
      {
        id: "osm-park",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "park",
        paint: {
          "fill-color": "#e2e6dc",
          "fill-opacity": 0.7,
        },
      },
      {
        id: "osm-water",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "water",
        paint: {
          "fill-color": "#d2dce0",
          "fill-opacity": 0.92,
        },
      },
      {
        id: "osm-waterway",
        type: "line",
        source: "openmaptiles",
        "source-layer": "waterway",
        paint: {
          "line-color": "#c3d1d6",
          "line-width": 1.6,
        },
      },
      {
        id: "osm-building-fill",
        type: "fill",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 12,
        paint: {
          "fill-color": "#e4e1d7",
          "fill-opacity": 0.85,
        },
      },
      {
        id: "osm-roads-local",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["minor", "service", "track", "tertiary"]],
        ],
        paint: {
          "line-color": "#d4d0c5",
          "line-width": 1,
        },
      },
      {
        id: "osm-roads-major",
        type: "line",
        source: "openmaptiles",
        "source-layer": "transportation",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["motorway", "trunk", "primary", "secondary"]],
        ],
        paint: {
          "line-color": "#bab6aa",
          "line-width": 2,
        },
      },
      {
        id: "osm-place-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        filter: [
          "in",
          ["get", "class"],
          ["literal", ["city", "town", "village"]],
        ],
        layout: {
          "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
          "text-font": ["Noto Sans Regular"],
          "text-size": 10.5,
          "text-padding": 14,
        },
        paint: {
          "text-color": "#585b54",
          "text-halo-color": "#f2f1eb",
          "text-halo-width": 1.6,
        },
      },
    ],
  };
}
