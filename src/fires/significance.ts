export type SignificanceTier = 'major' | 'notable' | 'minor' | 'insignificant';

/**
 * Tiers are calibrated so that MAJOR + NOTABLE reproduce the official "significant fires" lists
 * (the cut-off is roughly 10 km2). Kept separate from the score, which only orders the queue.
 */
export const tierForArea = (peakAreaKm2: number): SignificanceTier => {
    if (peakAreaKm2 >= 100) {
        return 'major';
    }
    if (peakAreaKm2 >= 10) {
        return 'notable';
    }
    if (peakAreaKm2 >= 1) {
        return 'minor';
    }
    return 'insignificant';
};

const WEIGHTS = { area: 2, span: 1, activity: 0.5, locality: 3 };

export type SignificanceInput = {
    peakAreaKm2: number;
    spanDays: number;
    snapshotCount: number;
    /** 0 or 1 today; wired to a localities gazetteer later. See docs/editorial-plan.md. */
    localityHit?: number;
};

export const significanceScore = ({
    peakAreaKm2,
    spanDays,
    snapshotCount,
    localityHit = 0,
}: SignificanceInput): number => {
    return (
        WEIGHTS.area * Math.log10(peakAreaKm2 + 1) +
        WEIGHTS.span * Math.log10(spanDays + 1) +
        WEIGHTS.activity * Math.log10(snapshotCount + 1) +
        WEIGHTS.locality * localityHit
    );
};
