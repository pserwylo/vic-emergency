import path from 'node:path';
import express from 'express';
import logger from '../logger';
import { fetchChangedGeoJson, fetchGeoJson, fetchUniqueTimePoints } from '../db';
import { createChangeCollection, createFeatureCollection } from '../create-feature-collection';
import { CronJob } from 'cron';
import { fetchGeojson } from '../fetch-geojson';
import { fetchIncidents } from '../fetch-incidents';
import { maybeImportGeoJson } from '../import-geojson';
import { importIncidents } from '../import-incidents';
import { AxiosError } from 'axios';

const app = express();

app.use(express.static(path.join(__dirname, '..', '..', 'dist', 'client')));

const port = 3000;

app.get('/api/features/dates', async (req, res) => {
    const timePoints = await fetchUniqueTimePoints();
    res.json(timePoints.map((d) => d.toISOString()));
});

app.get('/api/features/:date/geojson', async (req, res) => {
    const date = new Date(req.params.date);
    const geoJson = await fetchGeoJson(date);

    const featureCollection = createFeatureCollection(geoJson);
    res.json(featureCollection);
});

app.get('/api/features/:date/changes', async (req, res) => {
    const date = new Date(req.params.date);
    const changed = await fetchChangedGeoJson(date);

    res.json(createChangeCollection(changed));
});

const cronMins = 10;
CronJob.from({
    cronTime: `*/${cronMins} * * * *`,
    onTick: async function () {
        try {
            const geojson = await fetchGeojson();
            maybeImportGeoJson(geojson);
        } catch (e) {
            if (e instanceof AxiosError) {
                logger.error(`Error fetching geojson: ${e.message}`);
            } else {
                logger.error(`Error fetching geojson`);
            }
        }
        try {
            const incidents = await fetchIncidents();
            await importIncidents(incidents);
        } catch (e) {
            if (e instanceof AxiosError) {
                logger.error(`Error fetching incidents: ${e.message}`);
            } else {
                logger.error(`Error fetching incidents`);
            }
        }
        logger.info(`Will check again in ${cronMins} minutes.`);
    },
    start: true,
    timeZone: 'Australia/Melbourne',
});

app.listen(port, () => {
    logger.info(`Listening on port ${port}`);
});
