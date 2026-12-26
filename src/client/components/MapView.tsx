import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { FeatureCollection, Feature, Geometry } from 'geojson';

const INITIAL_CENTER: L.LatLngExpression = [-37.840935, 144.946457];
const INITIAL_ZOOM = 8;
const CHANGES_PANE = 'changes';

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
}: {
    collection: FeatureCollection | null;
    highlights: FeatureCollection | null;
}) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const layerRef = useRef<L.GeoJSON | null>(null);
    const highlightRef = useRef<L.GeoJSON | null>(null);

    useEffect(() => {
        if (containerRef.current == null || mapRef.current != null) {
            return;
        }
        const map = L.map(containerRef.current).setView(INITIAL_CENTER, INITIAL_ZOOM);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution:
                '&copy; <a href="http://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
        const pane = map.createPane(CHANGES_PANE);
        pane.style.zIndex = '650';
        mapRef.current = map;

        return () => {
            map.remove();
            mapRef.current = null;
        };
    }, []);

    useEffect(() => {
        const map = mapRef.current;
        if (map == null) {
            return;
        }
        if (layerRef.current != null) {
            map.removeLayer(layerRef.current);
            layerRef.current = null;
        }
        if (collection != null) {
            layerRef.current = L.geoJSON(collection).addTo(map);
        }
    }, [collection]);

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
            style: (feature?: Feature<Geometry, { change?: string }>) =>
                changeStyle(feature?.properties?.change),
        }).addTo(map);
        highlightRef.current = layer;

        const bounds = layer.getBounds();
        if (bounds.isValid()) {
            map.fitBounds(bounds, { padding: [24, 24], maxZoom: 14 });
        }
    }, [highlights]);

    return <div className="map" ref={containerRef} />;
}
