export type BBox = [number, number, number, number];

export type ShareState = {
    bbox: BBox | null;
    from: number | null;
    to: number | null;
    time: number | null;
    speed: number | null;
    playing: boolean;
    loop: boolean;
};

const parseNumber = (value: string | null): number | null => {
    if (value == null || value === '') {
        return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

/** Parse an explorer share state from a query string (with or without the leading '?'). */
export function parseShareState(search: string): ShareState | null {
    const raw = search.startsWith('?') ? search.slice(1) : search;
    if (raw === '') {
        return null;
    }

    const params = new URLSearchParams(raw);

    let bbox: BBox | null = null;
    const bboxRaw = params.get('bbox');
    if (bboxRaw != null) {
        const parts = bboxRaw.split(',').map(Number);
        if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) {
            bbox = [parts[0], parts[1], parts[2], parts[3]];
        }
    }

    return {
        bbox,
        from: parseNumber(params.get('from')),
        to: parseNumber(params.get('to')),
        time: parseNumber(params.get('t')),
        speed: parseNumber(params.get('speed')),
        playing: params.get('play') === '1',
        loop: params.get('loop') === '1',
    };
}

/** Serialise explorer state into a query string (including the leading '?'), or '' when empty. */
export function serializeShareState(state: ShareState): string {
    const params = new URLSearchParams();
    if (state.bbox != null) {
        params.set('bbox', state.bbox.map((n) => n.toFixed(5)).join(','));
    }
    if (state.from != null) {
        params.set('from', String(Math.round(state.from)));
    }
    if (state.to != null) {
        params.set('to', String(Math.round(state.to)));
    }
    if (state.time != null) {
        params.set('t', String(Math.round(state.time)));
    }
    if (state.speed != null) {
        params.set('speed', String(state.speed));
    }
    if (state.playing) {
        params.set('play', '1');
    }
    if (state.loop) {
        params.set('loop', '1');
    }
    const query = params.toString();
    return query === '' ? '' : `?${query}`;
}
