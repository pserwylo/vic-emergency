import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { DataGrid } from '@mui/x-data-grid';
import type { GridColDef } from '@mui/x-data-grid';
import { fetchJobRuns } from '../lib/api';
import type { JobRun } from '../lib/api';
import { formatFull } from '../lib/time';

type Row = {
    id: number;
    job: string;
    status: string;
    startedAt: number;
    duration: number | null;
    geometry: string;
    incidents: string;
    weather: string;
    fires: string;
    error: string | null;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
    typeof value === 'object' && value != null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;

const asNumber = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

const asBoolean = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);

const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const parseSummary = (raw: string | null): Record<string, unknown> | null => {
    if (raw == null || raw === '') {
        return null;
    }
    try {
        return asRecord(JSON.parse(raw));
    } catch {
        return null;
    }
};

const count = (value: unknown, label: string): string | null => {
    const number = asNumber(value);
    return number == null ? null : `${number} ${label}`;
};

const joinParts = (parts: (string | null)[]): string =>
    parts.filter((part): part is string => part != null && part !== '').join(' · ');

const formatGeometry = (value: unknown): string => {
    const record = asRecord(value);
    if (record == null) {
        return '';
    }
    const changed = asBoolean(record.changed);
    const features = count(record.featureCount, 'features');
    const removed = count(record.removedCount, 'removed');
    return joinParts([
        changed === true ? 'Changed' : changed === false ? 'Unchanged' : null,
        features,
        removed != null && record.removedCount !== 0 ? removed : null,
    ]);
};

const formatIncidents = (value: unknown): string => {
    const record = asRecord(value);
    if (record == null) {
        return '';
    }
    const imported = count(record.incidentCount, 'incidents');
    const removed = count(record.removedCount, 'removed');
    return joinParts([imported, removed != null && record.removedCount !== 0 ? removed : null]);
};

const formatWeather = (value: unknown): string => {
    const record = asRecord(value);
    if (record == null) {
        return '';
    }
    return joinParts([
        count(record.stationCount, 'stations'),
        count(record.insertedCount, 'new observations'),
    ]);
};

const formatFires = (value: unknown): string => {
    const record = asRecord(value);
    if (record == null) {
        return asString(value) ?? '';
    }
    if (record.skipped != null) {
        return `Skipped — ${asString(record.skipped) ?? 'not run'}`;
    }
    if (record.error != null) {
        return 'Failed';
    }
    const parts = [
        count(record.created, 'created'),
        count(record.updated, 'updated'),
        count(record.retired, 'retired'),
        asNumber(record.attached) === 0 ? null : count(record.attached, 'attached'),
        asNumber(record.unchanged) === 0 ? null : count(record.unchanged, 'unchanged'),
        asNumber(record.ambiguous) === 0 ? null : count(record.ambiguous, 'ambiguous'),
    ];
    return joinParts(parts);
};

const columns: GridColDef<Row>[] = [
    { field: 'job', headerName: 'Activity', width: 110 },
    { field: 'status', headerName: 'Status', width: 90 },
    {
        field: 'startedAt',
        headerName: 'Started',
        width: 190,
        type: 'number',
        valueFormatter: (value: number) => formatFull(value),
    },
    {
        field: 'duration',
        headerName: 'Duration',
        width: 95,
        type: 'number',
        valueFormatter: (value: number | null) => (value == null ? '—' : `${value} ms`),
    },
    { field: 'geometry', headerName: 'Geometry', flex: 1, minWidth: 170 },
    { field: 'incidents', headerName: 'Incidents', flex: 1, minWidth: 150 },
    { field: 'weather', headerName: 'Weather', flex: 1, minWidth: 170 },
    { field: 'fires', headerName: 'Fires', flex: 1.5, minWidth: 230 },
    { field: 'error', headerName: 'Error', flex: 1, minWidth: 180 },
];

const toRow = (run: JobRun): Row => {
    const started = Date.parse(run.started_at);
    const finished = run.finished_at == null ? null : Date.parse(run.finished_at);
    const summary = parseSummary(run.summary);
    const isFireJob = run.job === 'fires';
    const jobLabel = run.job === 'cron' ? 'Feed sync' : isFireJob ? 'Suggestions' : run.job;
    return {
        id: run.id,
        job: jobLabel,
        status: run.status,
        startedAt: started,
        duration: finished == null ? null : finished - started,
        geometry: isFireJob ? '' : formatGeometry(summary?.geojson),
        incidents: isFireJob ? '' : formatIncidents(summary?.incidents),
        weather: isFireJob ? '' : formatWeather(summary?.weather),
        fires: isFireJob ? formatFires(summary) : '',
        error: run.error,
    };
};

export function JobsPage() {
    const [runs, setRuns] = useState<JobRun[]>([]);
    const [job, setJob] = useState('');

    useEffect(() => {
        fetchJobRuns(job === '' ? undefined : job)
            .then(setRuns)
            .catch(() => setRuns([]));
    }, [job]);

    return (
        <Box sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Typography variant="h5">Import log</Typography>
                <TextField
                    select
                    size="small"
                    label="Activity"
                    value={job}
                    onChange={(e) => setJob(e.target.value)}
                    sx={{ width: 160 }}
                >
                    <MenuItem value="">All</MenuItem>
                    <MenuItem value="cron">Feed sync</MenuItem>
                    <MenuItem value="fires">Suggestions</MenuItem>
                </TextField>
            </Stack>
            {runs.length === 0 ? (
                <Alert severity="info">No job runs recorded yet.</Alert>
            ) : (
                <Box sx={{ flex: 1, minHeight: 400 }}>
                    <DataGrid
                        rows={runs.map(toRow)}
                        columns={columns}
                        density="compact"
                        disableRowSelectionOnClick
                        pageSizeOptions={[25, 50, 100]}
                        initialState={{
                            pagination: { paginationModel: { pageSize: 50 } },
                            sorting: { sortModel: [{ field: 'startedAt', sort: 'desc' }] },
                        }}
                    />
                </Box>
            )}
        </Box>
    );
}
