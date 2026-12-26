import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { FeatureCollection } from 'geojson';

const INITIAL_CENTER: L.LatLngExpression = [-37.840935, 144.946457];
const INITIAL_ZOOM = 8;

export function MapView({ collection }: { collection: FeatureCollection | null }) {
    const containerRef = useRef<HTMLDivElement | null>(null);
    const mapRef = useRef<L.Map | null>(null);
    const layerRef = useRef<L.GeoJSON | null>(null);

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

    return <div className="map" ref={containerRef} />;
}
