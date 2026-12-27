import path from 'node:path';

export const downloadDir = path.join(__dirname, '..', 'data');

export const geoJsonUrl = 'https://emergency.vic.gov.au/public/impact-areas-geojson.json';

export const incidentsJsonUrl = 'https://data.emergency.vic.gov.au/Show?pageId=getIncidentJSON';

/**
 * BOM's state-based half-hourly observations for Victoria. Each `<station>` carries its latest
 * observation, so one request captures every Victorian station (~10 minute updates).
 */
export const victoriaObservationsUrl = 'https://www.bom.gov.au/fwo/IDV60920.xml';
