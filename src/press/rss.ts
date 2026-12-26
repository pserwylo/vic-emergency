import axios from 'axios';

export type FeedItem = {
    title: string;
    link: string;
    pubDate: string | null;
    source: string | null;
};

const decodeEntities = (value: string): string => {
    return value
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#0?39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
};

const tag = (block: string, name: string): string | null => {
    const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'));
    return match == null ? null : decodeEntities(match[1]);
};

/** Minimal RSS/Atom reader: enough for Google News and ABC feeds, no XML dependency. */
export const parseFeed = (xml: string): FeedItem[] => {
    const blocks =
        xml.match(/<item[\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s\S]*?<\/entry>/gi) ?? [];
    const items: FeedItem[] = [];
    for (const block of blocks) {
        const title = tag(block, 'title');
        // Atom uses <link href="..."/>; RSS uses <link>...</link>
        const hrefMatch = block.match(/<link[^>]*href="([^"]+)"/i);
        const link =
            tag(block, 'link') ?? (hrefMatch == null ? null : decodeEntities(hrefMatch[1]));
        if (title == null || link == null) {
            continue;
        }
        items.push({
            title,
            link,
            pubDate: tag(block, 'pubDate') ?? tag(block, 'published') ?? tag(block, 'updated'),
            source: tag(block, 'source'),
        });
    }
    return items;
};

export const fetchFeed = async (url: string, userAgent: string): Promise<FeedItem[]> => {
    const response = await axios.get<string>(url, {
        timeout: 20_000,
        responseType: 'text',
        headers: {
            'User-Agent': userAgent,
            Accept: 'application/rss+xml, application/xml, text/xml',
        },
    });
    return parseFeed(response.data);
};
