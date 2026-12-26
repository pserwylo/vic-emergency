import logger from '../logger';
import { FireRow, attachPress, getFireNames, listFires } from '../fires/store';
import { FeedItem } from './rss';
import { fetchAbcRecent, searchGoogleNews } from './sources';

const DAY = 86_400_000;
const STOPWORDS = new Set([
    'fire',
    'road',
    'track',
    'creek',
    'national',
    'park',
    'state',
    'forest',
    'complex',
    'victoria',
    'victorian',
    'unnamed',
]);

const tokensOf = (text: string): Set<string> => {
    const tokens = text
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 4 && !STOPWORDS.has(t) && !/^\d+$/.test(t));
    return new Set(tokens);
};

const publisherOf = (item: FeedItem): string => {
    if (item.source != null && item.source.length > 0) {
        return item.source;
    }
    try {
        return new URL(item.link).hostname.replace(/^www\./, '');
    } catch {
        return 'unknown';
    }
};

const relevanceOf = (item: FeedItem, tokens: Set<string>, fire: FireRow): number => {
    const title = item.title.toLowerCase();
    let hits = 0;
    for (const token of tokens) {
        if (title.includes(token)) {
            hits++;
        }
    }
    const overlap = tokens.size === 0 ? 0 : hits / tokens.size;

    let proximity = 0;
    const published = item.pubDate == null ? NaN : Date.parse(item.pubDate);
    if (!Number.isNaN(published)) {
        const first = Date.parse(fire.first_seen_at);
        const last = Date.parse(fire.last_seen_at);
        const days =
            published < first
                ? (first - published) / DAY
                : published > last
                  ? (published - last) / DAY
                  : 0;
        proximity = Math.max(0, 1 - days / 60);
    }

    return 0.7 * overlap + 0.3 * proximity;
};

const nameQuery = (fire: FireRow, names: string[]): string | null => {
    const preferred =
        fire.public_name ??
        fire.official_name ??
        names
            .slice()
            .sort((a, b) => b.length - a.length)
            .find((name) => !/^unnamed fire/i.test(name)) ??
        names[0];
    if (preferred == null || preferred.length === 0) {
        return null;
    }
    return `${preferred.replace(/-/g, ' ').replace(/\s+/g, ' ').trim()} fire`;
};

const storeMatches = async (
    fire: FireRow,
    items: FeedItem[],
    tokens: Set<string>,
): Promise<number> => {
    let stored = 0;
    for (const item of items) {
        const relevance = relevanceOf(item, tokens, fire);
        if (relevance < 0.4) {
            continue;
        }
        await attachPress(fire.id, {
            url: item.link,
            title: item.title,
            publisher: publisherOf(item),
            publishedAt: item.pubDate == null ? null : new Date(item.pubDate).toISOString(),
            matchedTerm: fire.public_name ?? fire.official_name,
            relevance,
        });
        stored++;
    }
    return stored;
};

/**
 * For each significant fire, search keyless feeds for mentions and store references for human
 * cross-validation. News is never used to *make* a grouping or name automatically.
 */
export const ingestPress = async (options: { limit?: number } = {}): Promise<number> => {
    const fires = await listFires({});
    const candidates = fires
        .filter(
            (f) => f.kind === 'fire' && f.significance !== 'insignificant' && f.status !== 'merged',
        )
        .sort((a, b) => b.significance_score - a.significance_score)
        .slice(0, options.limit ?? 40);

    let total = 0;
    for (const fire of candidates) {
        const names = (await getFireNames(fire.id)).map((n) => n.text);
        const query = nameQuery(fire, names);
        if (query == null) {
            continue;
        }
        const tokens = new Set([...tokensOf(query), ...names.flatMap((n) => [...tokensOf(n)])]);
        try {
            const items = await searchGoogleNews(query);
            const stored = await storeMatches(fire, items.slice(0, 15), tokens);
            total += stored;
            logger.info(`Press: ${fire.public_name ?? fire.slug} -> ${stored} references`);
        } catch (error) {
            logger.warn(
                `Press search failed for ${fire.slug}: ${error instanceof Error ? error.message : error}`,
            );
        }
    }

    logger.info(`Press: stored ${total} references for ${candidates.length} fires`);
    return total;
};

/** Match the current ABC News items against every significant fire. */
export const ingestAbc = async (): Promise<number> => {
    const items = await fetchAbcRecent();
    const fires = await listFires({}).then((all) =>
        all.filter((f) => f.kind === 'fire' && f.significance !== 'insignificant'),
    );
    let total = 0;
    for (const fire of fires) {
        const names = (await getFireNames(fire.id)).map((n) => n.text);
        const tokens = new Set(names.flatMap((n) => [...tokensOf(n)]));
        total += await storeMatches(fire, items, tokens);
    }
    logger.info(`Press: stored ${total} ABC references`);
    return total;
};
