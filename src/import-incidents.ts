import { Incident } from './fetch-incidents';
import { deactivateMissingIncidents, upsertIncident } from './db';
import logger from './logger';

/**
 * Records the incident feed append-only: a new `incident_version` row is only written when an
 * incident's tracked state actually changes (name, location, status, size, resources), so polling
 * every 10 minutes does not accumulate full snapshots of the feed.
 */
export const importIncidents = async (incidents: Incident[], updateDate: Date = new Date()) => {
    let addedCount = 0;
    let updatedCount = 0;
    for (const incident of incidents) {
        const action = await upsertIncident(incident, updateDate);
        if (action === 'added') addedCount++;
        if (action === 'updated') updatedCount++;
    }

    const removedIncidents = await deactivateMissingIncidents(incidents, updateDate);
    if (removedIncidents.length > 0) {
        logger.info(`Incidents no longer present: ["${removedIncidents.join('", "')}"]`);
    }
    return {
        incidentCount: incidents.length,
        addedCount,
        updatedCount,
        removedCount: removedIncidents.length,
    };
};
