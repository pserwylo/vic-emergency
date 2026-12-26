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

/** Parse a location fragment into shared-view state, or null when there is nothing to restore. */
export function parseFragment(hash: string): ShareState | null {
    const raw = hash.startsWith('#') ? hash.slice(1) : hash;
    if (raw === '') {
        return null;
    }

    const params = new Map<string, string>();
    for (const part of raw.split('&')) {
        const eq = part.indexOf('=');
        if (eq < 0) {
            continue;
        }
        params.set(decodeURIComponent(part.slice(0, eq)), decodeURIComponent(part.slice(eq + 1)));
    }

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
        from: parseNumber(params.get('from') ?? null),
        to: parseNumber(params.get('to') ?? null),
        time: parseNumber(params.get('t') ?? null),
        speed: parseNumber(params.get('speed') ?? null),
        playing: params.get('play') === '1',
        loop: params.get('loop') === '1',
    };
}

/** Serialise shared-view state into a location fragment (including the leading '#'). */
export function serializeFragment(state: ShareState): string {
    const parts: string[] = [];
    if (state.bbox != null) {
        parts.push(`bbox=${state.bbox.map((n) => n.toFixed(5)).join(',')}`);
    }
    if (state.from != null) {
        parts.push(`from=${Math.round(state.from)}`);
    }
    if (state.to != null) {
        parts.push(`to=${Math.round(state.to)}`);
    }
    if (state.time != null) {
        parts.push(`t=${Math.round(state.time)}`);
    }
    if (state.speed != null) {
        parts.push(`speed=${state.speed}`);
    }
    if (state.playing) {
        parts.push('play=1');
    }
    if (state.loop) {
        parts.push('loop=1');
    }
    return parts.length > 0 ? `#${parts.join('&')}` : '';
}
