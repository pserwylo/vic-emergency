import axios from 'axios';
import logger from '../logger';
import { USER_AGENT } from './sources';

export type OfficialFire = { name: string; hectares: number };

const CFA_SIGNIFICANT_URL =
    'https://www.cfa.vic.gov.au/about-us/who-we-are/history-and-major-fires/2025-2026-bushfires';

/**
 * The CFA "significant fires" page lists canonical names and burnt area. It is behind Cloudflare,
 * so this is best-effort: a failure is logged and the caller continues without official names.
 */
export const fetchCfaSignificantFires = async (): Promise<OfficialFire[]> => {
    try {
        const response = await axios.get<string>(CFA_SIGNIFICANT_URL, {
            timeout: 20_000,
            responseType: 'text',
            headers: { 'User-Agent': USER_AGENT },
        });
        const text = response.data.replace(/<[^>]+>/g, '\n');
        const fires: OfficialFire[] = [];
        const pattern = /([A-Z][A-Za-z()\u2013\u2014\-' ]{3,80}?)\s+([\d,]{3,})\s*ha/g;
        let match: RegExpExecArray | null;
        while ((match = pattern.exec(text)) != null) {
            const name = match[1].replace(/\s+/g, ' ').trim();
            const hectares = Number(match[2].replace(/,/g, ''));
            if (Number.isFinite(hectares) && hectares > 0) {
                fires.push({ name, hectares });
            }
        }
        logger.info(`Parsed ${fires.length} official fires from the CFA page`);
        return fires;
    } catch (error) {
        logger.warn(
            `Could not fetch CFA significant fires: ${error instanceof Error ? error.message : error}`,
        );
        return [];
    }
};
