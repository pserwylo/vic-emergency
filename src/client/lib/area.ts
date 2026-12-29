export const hectaresOf = (km2: number): number => km2 * 100;

export const formatHectares = (km2: number): string =>
    `${Math.round(hectaresOf(km2)).toLocaleString()} ha`;
