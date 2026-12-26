import axios from 'axios';
import logger from './logger';
import { incidentsJsonUrl } from './config';

/**
 * A single incident from the VicEmergency incident feed
 * (https://data.emergency.vic.gov.au/Show?pageId=getIncidentJSON).
 *
 * `incidentNo` is a stable, monotonically-increasing identity for an incident for its whole
 * life, unlike the burn-area feed whose feature ids change on every update.
 */
export type Incident = {
    incidentNo: number;
    incidentType: string;
    incidentLocation: string;
    incidentStatus: string;
    incidentSize: string;
    name: string;
    territory: string;
    resourceCount: number;
    latitude: number;
    longitude: number;
    fireDistrict: string;
    municipality: string;
    category1: string;
    category2: string;
    agency: string;
    /** Local (Australia/Melbourne) wall-clock, e.g. "26/12/2026 23:52:00". */
    originDateTime: string;
    /** Local (Australia/Melbourne) wall-clock, e.g. "26/12/2026 23:52:00". */
    lastUpdateDateTime: string;
    /** Epoch milliseconds for lastUpdateDateTime. */
    lastUpdatedDt: number;
};

export const fetchIncidents = async (): Promise<Incident[]> => {
    logger.debug(`Downloading incidents from ${incidentsJsonUrl}`);
    const response = await axios.get(incidentsJsonUrl);
    return response.data.results as Incident[];
};
