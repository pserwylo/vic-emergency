import { useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { fetchJobRuns } from '../lib/api';
import type { JobRun } from '../lib/api';
import { formatFull } from '../lib/time';

type Delta = {
    added?: number | null;
    updated?: number | null;
    removed?: number | null;
    attached?: number | null;
};

type Row = {
    id: number;
    job: string;
    status: string;
    startedAt: number;
    duration: number | null;
    geometry: Delta | null;
    incidents: Delta | null;
    weather: Delta | null;
    fires: Delta | null;
    error: string | null;
};

const asRecord = (value: unknown): Record<string, unknown> | null =>
    typeof value === 'object' && value != null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : null;

const asNumber = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;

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

const deltaOf = (value: unknown): Delta | null => {
    const record = asRecord(value);
    if (record == null) {
        return null;
    }
    return {
        added: asNumber(record.addedCount),
        updated: asNumber(record.updatedCount),
        removed: asNumber(record.removedCount),
    };
};

const weatherDeltaOf = (value: unknown): Delta | null => {
    const record = asRecord(value);
    return record == null ? null : { added: asNumber(record.insertedCount) };
};

const firesDeltaOf = (value: unknown): Delta | null => {
    const record = asRecord(value);
    if (record == null || record.skipped != null || record.error != null) {
        return null;
    }
    return {
        added: asNumber(record.created),
        updated: asNumber(record.updated),
        removed: asNumber(record.retired),
        attached: asNumber(record.attached),
    };
};

const toRow = (run: JobRun): Row => {
    const started = Date.parse(run.started_at);
    const finished = run.finished_at == null ? null : Date.parse(run.finished_at);
    const summary = parseSummary(run.summary);
    const isFireJob = run.job === 'fires';
    return {
        id: run.id,
        job: run.job === 'cron' ? 'Feed sync' : isFireJob ? 'Suggestions' : run.job,
        status: run.status,
        startedAt: started,
        duration: finished == null ? null : finished - started,
        geometry: isFireJob ? null : deltaOf(summary?.geojson),
        incidents: isFireJob ? null : deltaOf(summary?.incidents),
        weather: isFireJob ? null : weatherDeltaOf(summary?.weather),
        fires: isFireJob ? firesDeltaOf(summary) : null,
        error: run.error,
    };
};

const statusColour = (status: string): string => {
    if (status === 'ok') return 'success.main';
    if (status === 'error') return 'error.main';
    if (status === 'running') return 'warning.main';
    return 'text.disabled';
};

function DeltaCell({ delta }: { delta: Delta | null }) {
    if (delta == null) {
        return (
            <Typography variant="body2" color="text.disabled">
                —
            </Typography>
        );
    }
    const added = delta.added ?? 0;
    const updated = delta.updated ?? 0;
    const removed = delta.removed ?? 0;
    const attached = delta.attached ?? 0;
    const unchanged = added === 0 && updated === 0 && removed === 0 && attached === 0;
    return (
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'baseline', flexWrap: 'wrap' }}>
            {added > 0 && (
                <Box component="span" sx={{ color: 'success.main', fontWeight: 600 }}>
                    +{added}
                </Box>
            )}
            {updated > 0 && (
                <Box component="span" sx={{ color: 'warning.main', fontWeight: 600 }}>
                    ~{updated}
                </Box>
            )}
            {removed > 0 && (
                <Box component="span" sx={{ color: 'error.main', fontWeight: 600 }}>
                    -{removed}
                </Box>
            )}
            {attached > 0 && (
                <Box component="span" sx={{ color: 'success.main' }}>
                    +{attached} attached
                </Box>
            )}
            {unchanged && (
                <Typography variant="body2" color="text.disabled">
                    0
                </Typography>
            )}
        </Stack>
    );
}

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
                <Typography variant="caption" color="text.secondary">
                    + added · ~ updated · - removed
                </Typography>
            </Stack>
            {runs.length === 0 ? (
                <Alert severity="info">No job runs recorded yet.</Alert>
            ) : (
                <TableContainer component={Paper} variant="outlined" sx={{ flex: 1 }}>
                    <Table size="small" stickyHeader>
                        <TableHead>
                            <TableRow>
                                <TableCell>Started</TableCell>
                                <TableCell>Activity</TableCell>
                                <TableCell>Geometry</TableCell>
                                <TableCell>Incidents</TableCell>
                                <TableCell>Weather</TableCell>
                                <TableCell>Suggestions</TableCell>
                                <TableCell>Error</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {runs.map((run) => {
                                const row = toRow(run);
                                return (
                                    <TableRow key={row.id} hover>
                                        <TableCell>
                                            <Typography variant="body2">
                                                {formatFull(row.startedAt)}
                                            </Typography>
                                            {row.duration != null && (
                                                <Typography
                                                    variant="caption"
                                                    color="text.secondary"
                                                >
                                                    {row.duration} ms
                                                </Typography>
                                            )}
                                        </TableCell>
                                        <TableCell>
                                            <Stack
                                                direction="row"
                                                spacing={1}
                                                sx={{ alignItems: 'center' }}
                                            >
                                                <Box
                                                    sx={{
                                                        width: 8,
                                                        height: 8,
                                                        borderRadius: '50%',
                                                        bgcolor: statusColour(row.status),
                                                    }}
                                                />
                                                <Typography variant="body2">{row.job}</Typography>
                                            </Stack>
                                        </TableCell>
                                        <TableCell>
                                            <DeltaCell delta={row.geometry} />
                                        </TableCell>
                                        <TableCell>
                                            <DeltaCell delta={row.incidents} />
                                        </TableCell>
                                        <TableCell>
                                            <DeltaCell delta={row.weather} />
                                        </TableCell>
                                        <TableCell>
                                            <DeltaCell delta={row.fires} />
                                        </TableCell>
                                        <TableCell>
                                            {row.error != null && (
                                                <Typography variant="caption" color="error">
                                                    {row.error}
                                                </Typography>
                                            )}
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </Box>
    );
}
