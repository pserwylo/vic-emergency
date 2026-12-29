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
    summary: string;
    error: string | null;
};

const columns: GridColDef<Row>[] = [
    { field: 'job', headerName: 'Job', width: 100 },
    { field: 'status', headerName: 'Status', width: 100 },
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
        width: 100,
        type: 'number',
        valueFormatter: (value: number | null) => (value == null ? '—' : `${value} ms`),
    },
    { field: 'summary', headerName: 'Summary', flex: 1, minWidth: 360 },
    { field: 'error', headerName: 'Error', flex: 1, minWidth: 200 },
];

const toRow = (run: JobRun): Row => {
    const started = Date.parse(run.started_at);
    const finished = run.finished_at == null ? null : Date.parse(run.finished_at);
    return {
        id: run.id,
        job: run.job,
        status: run.status,
        startedAt: started,
        duration: finished == null ? null : finished - started,
        summary: run.summary ?? '',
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
                    label="Job"
                    value={job}
                    onChange={(e) => setJob(e.target.value)}
                    sx={{ width: 160 }}
                >
                    <MenuItem value="">All</MenuItem>
                    <MenuItem value="cron">Cron</MenuItem>
                    <MenuItem value="fires">Fires</MenuItem>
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
