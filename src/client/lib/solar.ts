const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const JULIAN_UNIX_EPOCH = 2440587.5;
const J2000 = 2451545.0;
const MS_PER_DAY = 86_400_000;
const MS_PER_HOUR = 3_600_000;
const J2000_MS = Date.UTC(2000, 0, 1, 12);

const fromJulian = (julian: number) => (julian - JULIAN_UNIX_EPOCH) * MS_PER_DAY;

export type SunTimes = { sunrise: number; sunset: number };

/**
 * Sunrise and sunset (Unix ms) for the local day containing `time` at the given
 * coordinates, using the standard mean-solar-time approximation. Longitude is
 * east-positive and only sets which solar day the times belong to. Returns null
 * when the sun neither rises nor sets (polar day or night).
 */
export function sunTimes(time: number, lat: number, lng: number): SunTimes | null {
    // Align the day boundary with local solar midnight, then anchor the
    // calculation at that day's noon so the mean-solar-time formula lines up.
    const shifted = time + (lng / 15) * MS_PER_HOUR;
    const localNoon = Math.floor(shifted / MS_PER_DAY) * MS_PER_DAY + MS_PER_DAY / 2;
    const day = Math.round((localNoon - J2000_MS) / MS_PER_DAY);
    const meanSolar = day - lng / 360;
    const meanAnomaly = (357.5291 + 0.98560028 * meanSolar) % 360;
    const M = meanAnomaly * DEG;
    const centre = 1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M);
    const eclipticLng = (meanAnomaly + centre + 180 + 102.9372) % 360;
    const L = eclipticLng * DEG;
    const transit = J2000 + meanSolar + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
    const sinDeclination = Math.sin(L) * Math.sin(23.44 * DEG);
    const cosDeclination = Math.cos(Math.asin(sinDeclination));
    const cosHourAngle =
        (Math.sin(-0.833 * DEG) - Math.sin(lat * DEG) * sinDeclination) /
        (Math.cos(lat * DEG) * cosDeclination);
    if (cosHourAngle < -1 || cosHourAngle > 1) {
        return null;
    }
    const hourAngle = Math.acos(cosHourAngle) * RAD;
    return {
        sunrise: fromJulian(transit - hourAngle / 360),
        sunset: fromJulian(transit + hourAngle / 360),
    };
}
