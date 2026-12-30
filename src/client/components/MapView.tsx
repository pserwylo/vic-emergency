import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Feature, FeatureCollection, Geometry } from 'geojson';
import { DAY } from '../lib/time';
import type { BBox } from '../lib/url';

const INITIAL_CENTER: L.LatLngExpression = [-37.840935, 144.946457];
const INITIAL_ZOOM = 8;
const CHANGES_PANE = 'changes';

/** How long (in fire-history time) a changed boundary stays at full colour. */
const RECENT_SPAN = 2 * DAY;
const STEPS = 20;
const RING_DURATION = 1600;
const RING_MIN_DIAMETER = 40;
const RING_PADDING = 16;

const BASE_COLOUR = [51, 136, 255];
const HOT_COLOUR = [211, 67, 42];
const BASE_WEIGHT = 1;
const HOT_WEIGHT = 2.5;
const BASE_FILL_OPACITY = 0.12;
const HOT_FILL_OPACITY = 0.55;

type ChangeProperties = { changedAt?: string; change?: string };
type FeatureLayer = L.Path & { feature?: Feature<Geometry, ChangeProperties> };

const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

const recentStyles: L.PathOptions[] = Array.from({ length: STEPS + 1 }, (_, index) => {
    const t = index / STEPS;
    const colour = BASE_COLOUR.map((channel, i) =>
        Math.round(lerp(HOT_COLOUR[i], channel, t)),
    ).join(',');
    return {
        color: `rgb(${colour})`,
        weight: lerp(HOT_WEIGHT, BASE_WEIGHT, t),
        fillColor: `rgb(${colour})`,
        fillOpacity: lerp(HOT_FILL_OPACITY, BASE_FILL_OPACITY, t),
    };
});

const recentBucket = (changedAt: unknown, selectedTime: number): number => {
    if (typeof changedAt !== 'string') {
        return STEPS;
    }
    const changed = Date.parse(changedAt);
    if (Number.isNaN(changed)) {
        return STEPS;
    }
    const age = selectedTime - changed;
    if (age <= 0) {
        return 0;
    }
    if (age >= RECENT_SPAN) {
        return STEPS;
    }
    return Math.floor((age / RECENT_SPAN) * STEPS);
};

const changeStyle = (change: unknown): L.PathOptions => {
    if (change === 'removed') {
        return {
            color: '#6b6b6b',
            weight: 2,
            dashArray: '5 4',
            fillColor: '#6b6b6b',
            fillOpacity: 0.1,
        };
    }
    return { color: '#d3432a', weight: 2, fillColor: '#d3432a', fillOpacity: 0.25 };
};

export function MapView({
    collection,
    highlights,
    selectedTime,
    initialBounds,
    zoomBounds,
    onBoundsChange,
    featureStyle,
}: {
    collection: FeatureCollection | null;
    highlights: FeatureCollection | null;
    selectedTime: number;
    initialBounds: BBox | null;
    zoomBounds?: BBox | null;
    onBoundsChange: (bbox: BBox) => void;
    featureStyle?: L.PathOptions;
}) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const layerRef = useRef<L.GeoJSON | null>(null);
    const highlightRef = useRef<L.GeoJSON | null>(null);
    const ringMarkersRef = useRef<L.Marker[]>([]);
    const ringTimerRef = useRef<number | null>(null);
    const selectedTimeRef = useRef(selectedTime);
    const bucketCache = useRef<Map<L.Path, number>>(new Map());
    const onBoundsChangeRef = useRef(onBoundsChange);

    useEffect(() => {
        selectedTimeRef.current = selectedTime;
    }, [selectedTime]);

    useEffect(() => {
        onBoundsChangeRef.current = onBoundsChange;
    }, [onBoundsChange]);

    useEffect(() => {
        if (containerRef.current == null || mapRef.current != null) {
            return;
        }
        const map = L.map(containerRef.current).setView(INITIAL_CENTER, INITIAL_ZOOM);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution:
                '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a> | ' +
                '&copy; <a href="https://www.bom.gov.au" target="_blank" rel="noopener noreferrer">Bureau of Meteorology</a>',
        }).addTo(map);
        const pane = map.createPane(CHANGES_PANE);
        pane.style.zIndex = '650';
        mapRef.current = map;

        if (initialBounds != null) {
            map.fitBounds(
                L.latLngBounds(
                    [initialBounds[1], initialBounds[0]],
                    [initialBounds[3], initialBounds[2]],
                ),
            );
        }

        const reportBounds = () => {
            const bounds = map.getBounds();
            onBoundsChangeRef.current([
                bounds.getWest(),
                bounds.getSouth(),
                bounds.getEast(),
                bounds.getNorth(),
            ]);
        };
        reportBounds();
        map.on('moveend', reportBounds);

        return () => {
            map.remove();
            mapRef.current = null;
        };
    }, [initialBounds]);

    useEffect(() => {
        const map = mapRef.current;
        if (map == null || zoomBounds == null) {
            return;
        }
        map.fitBounds(
            L.latLngBounds([zoomBounds[1], zoomBounds[0]], [zoomBounds[3], zoomBounds[2]]),
            { padding: [24, 24] },
        );
    }, [zoomBounds]);

    useEffect(() => {
        const map = mapRef.current;
        if (map == null) {
            return;
        }
        if (layerRef.current != null) {
            map.removeLayer(layerRef.current);
            layerRef.current = null;
        }
        bucketCache.current.clear();
        if (collection != null) {
            layerRef.current = L.geoJSON(collection, {
                style:
                    featureStyle ??
                    ((feature) =>
                        recentStyles[
                            recentBucket(feature?.properties?.changedAt, selectedTimeRef.current)
                        ]),
            }).addTo(map);
        }
    }, [collection, featureStyle]);

    useEffect(() => {
        if (featureStyle != null) {
            return;
        }
        const layer = layerRef.current;
        if (layer == null) {
            return;
        }
        layer.eachLayer((sub) => {
            const path = sub as FeatureLayer;
            if (typeof path.setStyle !== 'function') {
                return;
            }
            const bucket = recentBucket(path.feature?.properties?.changedAt, selectedTime);
            if (bucketCache.current.get(path) === bucket) {
                return;
            }
            bucketCache.current.set(path, bucket);
            path.setStyle(recentStyles[bucket]);
        });
    }, [selectedTime, collection, featureStyle]);

    useEffect(() => {
        const map = mapRef.current;
        if (map == null) {
            return;
        }
        if (highlightRef.current != null) {
            map.removeLayer(highlightRef.current);
            highlightRef.current = null;
        }
        if (highlights == null || highlights.features.length === 0) {
            return;
        }
        const layer = L.geoJSON(highlights, {
            pane: CHANGES_PANE,
            style: (feature?: Feature<Geometry, ChangeProperties>) =>
                changeStyle(feature?.properties?.change),
        }).addTo(map);
        highlightRef.current = layer;
    }, [highlights]);

    useEffect(() => {
        const map = mapRef.current;
        const clearRings = () => {
            if (ringTimerRef.current != null) {
                window.clearTimeout(ringTimerRef.current);
                ringTimerRef.current = null;
            }
            for (const marker of ringMarkersRef.current) {
                marker.remove();
            }
            ringMarkersRef.current = [];
        };
        clearRings();
        if (map == null || highlights == null || highlights.features.length === 0) {
            return clearRings;
        }

        for (const feature of highlights.features) {
            const bounds = L.geoJSON(feature).getBounds();
            if (!bounds.isValid()) {
                continue;
            }
            const northWest = map.latLngToContainerPoint(bounds.getNorthWest());
            const southEast = map.latLngToContainerPoint(bounds.getSouthEast());
            const diameter = Math.max(
                RING_MIN_DIAMETER,
                Math.hypot(southEast.x - northWest.x, southEast.y - northWest.y) + RING_PADDING,
            );
            const marker = L.marker(bounds.getCenter(), {
                pane: CHANGES_PANE,
                interactive: false,
                keyboard: false,
                icon: L.divIcon({
                    className: 'change-ring-marker',
                    html: '<div class="change-ring"></div>',
                    iconSize: [diameter, diameter],
                    iconAnchor: [diameter / 2, diameter / 2],
                }),
            }).addTo(map);
            ringMarkersRef.current.push(marker);
        }

        if (ringMarkersRef.current.length > 0) {
            ringTimerRef.current = window.setTimeout(clearRings, RING_DURATION);
        }
        return clearRings;
    }, [highlights]);

    return <div className="map" ref={containerRef} />;
}
