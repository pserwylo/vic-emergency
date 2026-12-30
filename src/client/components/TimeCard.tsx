import { ArrowUp } from 'lucide-react';
import { DAY, MINUTE, clamp, formatDate, formatFull, formatTime } from '../lib/time';
import { sunTimes } from '../lib/solar';
import type { WeatherSnapshot } from '../lib/api';

/** Half-width of the dawn/dusk blend window on either side of sunrise/sunset. */
const TWILIGHT = 40 * MINUTE;

const ARCH_RADIUS = 86;
const CLOCK_RADIUS = 60;
const CLOCK_CENTRE = 0;

type Rgb = [number, number, number];

const mix = (from: Rgb, to: Rgb, t: number): string => {
    const channel = (index: number) => Math.round(from[index] + (to[index] - from[index]) * t);
    return `rgb(${channel(0)}, ${channel(1)}, ${channel(2)})`;
};

type Phase = { phase: 'day' | 'night'; progress: number; rise: number; set: number };

/**
 * Where the current time sits in the day/night cycle. During the day the sun
 * tracks sunrise → sunset; at night the moon tracks sunset → the next sunrise.
 */
function phaseAt(time: number, lat: number, lng: number): Phase {
    const today = sunTimes(time, lat, lng);
    if (today == null) {
        return { phase: 'day', progress: 0.5, rise: time, set: time };
    }
    if (time >= today.sunrise && time <= today.sunset) {
        return {
            phase: 'day',
            progress: clamp((time - today.sunrise) / (today.sunset - today.sunrise), 0, 1),
            rise: today.sunrise,
            set: today.sunset,
        };
    }
    const previous = sunTimes(time - DAY, lat, lng);
    const next = sunTimes(time + DAY, lat, lng);
    if (time < today.sunrise) {
        const rise = previous?.sunset ?? today.sunrise - 12 * 60 * MINUTE;
        return {
            phase: 'night',
            progress: clamp((time - rise) / (today.sunrise - rise), 0, 1),
            rise,
            set: today.sunrise,
        };
    }
    const set = next?.sunrise ?? today.sunset + 12 * 60 * MINUTE;
    return {
        phase: 'night',
        progress: clamp((time - today.sunset) / (set - today.sunset), 0, 1),
        rise: today.sunset,
        set,
    };
}

/** 1 in full daylight, 0 in full night, eased across dawn and dusk. */
function daynessAt(time: number, lat: number, lng: number): number {
    const today = sunTimes(time, lat, lng);
    if (today == null) {
        return 1;
    }
    const rising = clamp((time - (today.sunrise - TWILIGHT)) / (2 * TWILIGHT), 0, 1);
    const setting = clamp((today.sunset + TWILIGHT - time) / (2 * TWILIGHT), 0, 1);
    return Math.min(rising, setting);
}

const TICKS = Array.from({ length: 12 }, (_, index) => index * 30);

/** Conditions on one line, wind on its own line so it never breaks mid-reading. */
const weatherSummary = (
    weather: WeatherSnapshot,
): { conditions: string | null; wind: string | null } => {
    const conditions = [
        weather.airTemp == null ? null : `${weather.airTemp.toFixed(1)}°C`,
        weather.relHumidity == null ? null : `${weather.relHumidity}%`,
    ]
        .filter((part): part is string => part != null)
        .join(' · ');
    const wind =
        weather.windSpdKmh == null
            ? null
            : `${weather.windSpdKmh}` +
              `${weather.gustKmh == null ? '' : ` (${weather.gustKmh})`} km/h`;
    return { conditions: conditions === '' ? null : conditions, wind };
};

export function TimeCard({
    time,
    lat,
    lng,
    weather,
}: {
    time: number;
    lat: number;
    lng: number;
    weather: WeatherSnapshot | null;
}) {
    const { phase, progress } = phaseAt(time, lat, lng);
    const night = 1 - daynessAt(time, lat, lng);

    const cardBg = mix([255, 255, 255], [21, 26, 38], night);
    const cardFg = mix([38, 42, 50], [226, 232, 240], night);
    const faceFill = mix([248, 249, 251], [31, 39, 55], night);
    const faceStroke = mix([197, 202, 211], [78, 89, 110], night);

    const date = new Date(time);
    const observedTime = weather == null ? null : Date.parse(weather.observedAt);
    const observedLabel =
        observedTime == null
            ? ''
            : new Date(observedTime).toDateString() === date.toDateString()
              ? formatTime(observedTime)
              : `${formatDate(observedTime)} ${formatTime(observedTime)}`;
    const summary = weather == null ? null : weatherSummary(weather);
    const seconds = date.getSeconds() + date.getMilliseconds() / 1000;
    const minutes = date.getMinutes() + seconds / 60;
    const hours = (date.getHours() % 12) + minutes / 60;
    const hourAngle = hours * 30;
    const minuteAngle = minutes * 6;

    const bodyAngle = (180 - progress * 180) * (Math.PI / 180);
    const bodyX = ARCH_RADIUS * Math.cos(bodyAngle);
    const bodyY = -ARCH_RADIUS * Math.sin(bodyAngle);

    return (
        <div className="time-card" style={{ background: cardBg, color: cardFg }}>
            <svg viewBox="-100 -104 200 172" aria-hidden>
                <path
                    d={`M ${-ARCH_RADIUS} 0 A ${ARCH_RADIUS} ${ARCH_RADIUS} 0 0 1 ${ARCH_RADIUS} 0`}
                    fill="none"
                    stroke={faceStroke}
                    strokeWidth={1.5}
                    strokeDasharray="2 5"
                    strokeLinecap="round"
                />
                <g transform={`translate(${bodyX} ${bodyY})`}>
                    {phase === 'day' ? (
                        <g>
                            {Array.from({ length: 8 }, (_, index) => index * 45).map((angle) => (
                                <line
                                    key={angle}
                                    transform={`rotate(${angle})`}
                                    y1={-11}
                                    y2={-15.5}
                                    stroke="#f5a623"
                                    strokeWidth={2}
                                    strokeLinecap="round"
                                />
                            ))}
                            <circle r={9} fill="#f5a623" />
                        </g>
                    ) : (
                        <g>
                            <circle r={9} fill="#dbe1ea" />
                            <circle cx={4.5} cy={-3} r={8} fill={cardBg} />
                        </g>
                    )}
                </g>

                <circle r={CLOCK_RADIUS} fill={faceFill} stroke={faceStroke} strokeWidth={2} />
                {TICKS.map((angle, index) => (
                    <line
                        key={angle}
                        transform={`rotate(${angle})`}
                        y1={-(CLOCK_RADIUS - 2)}
                        y2={-(CLOCK_RADIUS - (index % 3 === 0 ? 11 : 7))}
                        stroke={faceStroke}
                        strokeWidth={index % 3 === 0 ? 2.5 : 1}
                        strokeLinecap="round"
                    />
                ))}
                <line
                    transform={`rotate(${hourAngle})`}
                    y1={5}
                    y2={-32}
                    stroke={cardFg}
                    strokeWidth={4.5}
                    strokeLinecap="round"
                />
                <line
                    transform={`rotate(${minuteAngle})`}
                    y1={6}
                    y2={-46}
                    stroke={cardFg}
                    strokeWidth={2.75}
                    strokeLinecap="round"
                />
                <circle cx={CLOCK_CENTRE} cy={CLOCK_CENTRE} r={3} fill={cardFg} />
            </svg>

            <div className="time-card__readout">{formatFull(time)}</div>

            {weather != null && (
                <div className="time-card__weather">
                    <div className="time-card__weather-values">
                        {summary?.conditions != null && <div>{summary.conditions}</div>}
                        {summary?.wind != null && (
                            <div className="time-card__weather-wind">
                                {weather.windDirDeg != null && (
                                    <ArrowUp
                                        className="time-card__weather-wind-icon"
                                        size={12}
                                        role="img"
                                        aria-label={
                                            weather.windDir == null
                                                ? 'Wind direction'
                                                : `Wind from ${weather.windDir}`
                                        }
                                        style={{
                                            transform: `rotate(${weather.windDirDeg + 180}deg)`,
                                        }}
                                    />
                                )}
                                {weather.windDir != null && (
                                    <span
                                        className="time-card__weather-wind-dir"
                                        aria-hidden={weather.windDirDeg != null || undefined}
                                    >
                                        {weather.windDir}
                                    </span>
                                )}
                                <span>{summary.wind}</span>
                            </div>
                        )}
                    </div>
                    <div className="time-card__weather-station">
                        {weather.station.name} · {observedLabel}
                    </div>
                    <div className="time-card__weather-source">
                        <a
                            href="https://www.bom.gov.au"
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label="Bureau of Meteorology"
                            title="Bureau of Meteorology"
                        >
                            <span className="time-card__weather-source-full">
                                © Bureau of Meteorology
                            </span>
                            <span className="time-card__weather-source-short">© BOM</span>
                        </a>
                    </div>
                </div>
            )}
        </div>
    );
}
