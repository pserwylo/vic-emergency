import { DAY, MINUTE, clamp, formatFull, formatTime } from '../lib/time';
import { sunTimes } from '../lib/solar';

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

export function TimeCard({ time, lat, lng }: { time: number; lat: number; lng: number }) {
    const { phase, progress, rise, set } = phaseAt(time, lat, lng);
    const night = 1 - daynessAt(time, lat, lng);

    const cardBg = mix([255, 255, 255], [21, 26, 38], night);
    const cardFg = mix([38, 42, 50], [226, 232, 240], night);
    const faceFill = mix([248, 249, 251], [31, 39, 55], night);
    const faceStroke = mix([197, 202, 211], [78, 89, 110], night);

    const date = new Date(time);
    const seconds = date.getSeconds() + date.getMilliseconds() / 1000;
    const minutes = date.getMinutes() + seconds / 60;
    const hours = (date.getHours() % 12) + minutes / 60;
    const hourAngle = hours * 30;
    const minuteAngle = minutes * 6;
    const secondAngle = seconds * 6;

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
                <line
                    transform={`rotate(${secondAngle})`}
                    y1={8}
                    y2={-52}
                    stroke="#d3432a"
                    strokeWidth={1.25}
                    strokeLinecap="round"
                />
                <circle cx={CLOCK_CENTRE} cy={CLOCK_CENTRE} r={3} fill={cardFg} />
            </svg>

            <div className="time-card__readout">{formatFull(time)}</div>
            <div className="time-card__caption">
                {phase === 'day' ? 'Sun' : 'Moon'} rises {formatTime(rise)} · sets {formatTime(set)}
            </div>
        </div>
    );
}
