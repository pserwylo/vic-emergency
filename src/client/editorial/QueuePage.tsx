import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { DataGrid } from '@mui/x-data-grid';
import type { GridColDef, GridRowParams } from '@mui/x-data-grid';
import { fetchFires, fetchLatestJobRun } from '../lib/api';
import type { FireListItem, JobRun } from '../lib/api';
import { formatFull } from '../lib/time';

type Row = {
    id: string;
    slug: string;
    name: string;
    significance: string;
    lastSeen: number;
    area: number;
    days: number;
    snapshots: number;
    status: string;
    score: number;
};

const TIER_ORDER = ['insignificant', 'minor', 'notable', 'major'] as const;
const STATUS_ORDER = ['suggested', 'confirmed', 'insignificant', 'merged'] as const;

const rankOf = (order: readonly string[], value: string): number => {
    const index = order.indexOf(value);
    return index === -1 ? 0 : index + 1;
};

const columns: GridColDef<Row>[] = [
    {
        field: 'name',
        headerName: 'Fire',
        flex: 1,
        minWidth: 220,
        sortComparator: (a: string, b: string) =>
            a.localeCompare(b, undefined, { sensitivity: 'base' }),
    },
    {
        field: 'significance',
        headerName: 'Tier',
        width: 120,
        valueGetter: (_value, row) => rankOf(TIER_ORDER, row.significance),
        valueFormatter: (value: number) => TIER_ORDER[value - 1] ?? '',
    },
    {
        field: 'lastSeen',
        headerName: 'Last seen',
        width: 170,
        type: 'number',
        valueFormatter: (value: number) => formatFull(value),
    },
    { field: 'area', headerName: 'Area km²', width: 110, type: 'number' },
    { field: 'days', headerName: 'Days', width: 90, type: 'number' },
    { field: 'snapshots', headerName: 'Snapshots', width: 110, type: 'number' },
    {
        field: 'status',
        headerName: 'Status',
        width: 120,
        valueGetter: (_value, row) => rankOf(STATUS_ORDER, row.status),
        valueFormatter: (value: number) => STATUS_ORDER[value - 1] ?? '',
    },
    { field: 'score', headerName: 'Score', width: 90, type: 'number' },
];

const toRow = (fire: FireListItem): Row => ({
    id: fire.id,
    slug: fire.slug,
    name: fire.public_name ?? fire.official_name ?? fire.slug,
    significance: fire.significance,
    lastSeen: Date.parse(fire.last_seen_at),
    area: Math.round(fire.peak_area_km2),
    days: Math.round(fire.span_days),
    snapshots: fire.snapshot_count,
    status: fire.status,
    score: Math.round(fire.significance_score * 10) / 10,
});

export function QueuePage() {
    const navigate = useNavigate();
    const [fires, setFires] = useState<FireListItem[]>([]);
    const [significance, setSignificance] = useState('');
    const [status, setStatus] = useState('suggested');
    const [lastRun, setLastRun] = useState<JobRun | null>(null);

    const load = useCallback(() => {
        fetchFires({
            significance: significance === '' ? undefined : significance,
            status: status === '' ? undefined : status,
        })
            .then(setFires)
            .catch(() => setFires([]));
    }, [significance, status]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        fetchLatestJobRun('fires')
            .then(setLastRun)
            .catch(() => setLastRun(null));
    }, []);

    const rows = useMemo(() => fires.map(toRow), [fires]);

    const onRowClick = (params: GridRowParams<Row>) => {
        navigate(`/editorial/fires/${params.row.slug}`);
    };

    return (
        <Box sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'baseline' }}>
                <Typography variant="h5">Candidate fires</Typography>
                {lastRun?.finished_at != null && (
                    <Typography variant="caption" color="text.secondary">
                        Suggestions last updated {formatFull(Date.parse(lastRun.finished_at))}
                    </Typography>
                )}
            </Stack>
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <TextField
                    select
                    size="small"
                    label="Tier"
                    value={significance}
                    onChange={(e) => setSignificance(e.target.value)}
                    sx={{ width: 160 }}
                >
                    <MenuItem value="">All</MenuItem>
                    <MenuItem value="major">Major</MenuItem>
                    <MenuItem value="notable">Notable</MenuItem>
                    <MenuItem value="minor">Minor</MenuItem>
                    <MenuItem value="insignificant">Insignificant</MenuItem>
                </TextField>
                <TextField
                    select
                    size="small"
                    label="Status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value)}
                    sx={{ width: 160 }}
                >
                    <MenuItem value="">All</MenuItem>
                    <MenuItem value="suggested">Suggested</MenuItem>
                    <MenuItem value="confirmed">Confirmed</MenuItem>
                    <MenuItem value="insignificant">Insignificant</MenuItem>
                    <MenuItem value="merged">Merged</MenuItem>
                </TextField>
                <Box sx={{ flexGrow: 1 }} />
            </Stack>
            {fires.length === 0 ? (
                <Alert severity="info">No fires match the current filters.</Alert>
            ) : (
                <Box sx={{ flex: 1, minHeight: 400 }}>
                    <DataGrid
                        rows={rows}
                        columns={columns}
                        density="compact"
                        disableRowSelectionOnClick
                        onRowClick={onRowClick}
                        pageSizeOptions={[25, 50, 100]}
                        initialState={{
                            pagination: { paginationModel: { pageSize: 50 } },
                            sorting: { sortModel: [{ field: 'score', sort: 'desc' }] },
                        }}
                    />
                </Box>
            )}
        </Box>
    );
}
