const DEG = Math.PI / 180;
const RAD = 180 / Math.PI;
const JULIAN_UNIX_EPOCH = 2440587.5;
const J2000 = 2451545.0;
const MS_PER_DAY = 86_400_000;

const toJulian = (time: number) => time / MS_PER_DAY + JULIAN_UNIX_EPOCH;
const fromJulian = (julian: number) => (julian - JULIAN_UNIX_EPOCH) * MS_PER_DAY;

export type SunTimes = { sunrise: number; sunset: number };

/**
 * Sunrise and sunset (Unix ms) for the day containing `time` at the given
 * coordinates, using the standard mean-solar-time approximation. Longitude is
 * east-positive. Returns null when the sun neither rises nor sets (polar day or
 * night).
 */
export function sunTimes(time: number, lat: number, lng: number): SunTimes | null {
    const day = Math.floor(toJulian(time) - J2000 + 0.0008);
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
