import type { FeatureCollection } from 'geojson';

export async function fetchTimepoints(): Promise<number[]> {
    const response = await fetch('/api/features/dates');
    if (!response.ok) {
        throw new Error(`Failed to load time points (${response.status})`);
    }
    const json = (await response.json()) as string[];
    return json.map((d) => new Date(d).getTime()).sort((a, b) => a - b);
}

export async function fetchFeatureCollection(at: number): Promise<FeatureCollection> {
    const date = new Date(at).toISOString();
    const response = await fetch(`/api/features/${date}/geojson`);
    if (!response.ok) {
        throw new Error(`Failed to load features (${response.status})`);
    }
    return (await response.json()) as FeatureCollection;
}

export async function fetchChanges(at: number): Promise<FeatureCollection> {
    const date = new Date(at).toISOString();
    const response = await fetch(`/api/features/${date}/changes`);
    if (!response.ok) {
        throw new Error(`Failed to load changes (${response.status})`);
    }
    return (await response.json()) as FeatureCollection;
}
