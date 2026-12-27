import { fetchFeed, FeedItem } from './rss';

/** A browser-like UA; several Victorian sources sit behind bot protection. */
export const USER_AGENT =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

export const googleNewsSearchUrl = (query: string): string =>
    `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-AU&gl=AU&ceid=AU:en`;

export const searchGoogleNews = async (query: string): Promise<FeedItem[]> => {
    return await fetchFeed(googleNewsSearchUrl(query), USER_AGENT);
};

/** ABC News topic feeds (RSS, no key). Add more topic ids as needed. */
export const ABC_FEEDS = ['https://www.abc.net.au/news/feed/51120/rss.xml'];

export const fetchAbcRecent = async (): Promise<FeedItem[]> => {
    const results = await Promise.allSettled(ABC_FEEDS.map((url) => fetchFeed(url, USER_AGENT)));
    const items: FeedItem[] = [];
    for (const result of results) {
        if (result.status === 'fulfilled') {
            items.push(...result.value);
        }
    }
    return items;
};
