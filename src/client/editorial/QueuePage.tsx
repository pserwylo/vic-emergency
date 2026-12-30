import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { useTheme } from '@mui/material/styles';
import { DataGrid } from '@mui/x-data-grid';
import type { GridColDef, GridRowParams } from '@mui/x-data-grid';
import { CircleCheck, CircleDashed, CircleMinus, GitMerge } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { fetchFires, fetchLatestJobRun } from '../lib/api';
import type { FireListItem, JobRun } from '../lib/api';
import { formatFull } from '../lib/time';
import { hectaresOf } from '../lib/area';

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

const STATUS_FILTERS = ['suggested', 'confirmed', 'insignificant', 'merged'] as const;

const STATUS_META: Record<string, { label: string; Icon: LucideIcon; color: string }> = {
    suggested: { label: 'Suggested', Icon: CircleDashed, color: '#ed6c02' },
    confirmed: { label: 'Confirmed', Icon: CircleCheck, color: '#2e7d32' },
    insignificant: { label: 'Insignificant', Icon: CircleMinus, color: '#757575' },
    merged: { label: 'Merged', Icon: GitMerge, color: '#6a1b9a' },
};

const rankOf = (order: readonly string[], value: string): number => {
    const index = order.indexOf(value);
    return index === -1 ? 0 : index + 1;
};

const buildColumns = (isNarrow: boolean): GridColDef<Row>[] => [
    {
        field: 'name',
        headerName: 'Fire',
        flex: 1,
        minWidth: isNarrow ? 160 : 240,
        sortComparator: (a: string, b: string) =>
            a.localeCompare(b, undefined, { sensitivity: 'base' }),
        renderCell: (params) => {
            const meta = STATUS_META[params.row.status];
            if (meta == null) {
                return params.value;
            }
            const Icon = meta.Icon;
            return (
                <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                    <Tooltip title={meta.label}>
                        <span
                            aria-label={meta.label}
                            style={{ display: 'inline-flex', color: meta.color }}
                        >
                            <Icon size={14} aria-hidden />
                        </span>
                    </Tooltip>
                    <span>{String(params.value)}</span>
                </Stack>
            );
        },
    },
    {
        field: 'lastSeen',
        headerName: 'Last seen',
        width: 170,
        type: 'number',
        valueFormatter: (value: number) => formatFull(value),
    },
    ...(isNarrow
        ? []
        : [
              {
                  field: 'significance',
                  headerName: 'Tier',
                  width: 120,
                  valueGetter: (_value: unknown, row: Row) => rankOf(TIER_ORDER, row.significance),
                  valueFormatter: (value: number) => TIER_ORDER[value - 1] ?? '',
              } satisfies GridColDef<Row>,
          ]),
    {
        field: 'area',
        headerName: 'Area (ha)',
        width: 110,
        type: 'number',
        valueFormatter: (value: number) => Math.round(value).toLocaleString(),
    },
    { field: 'days', headerName: 'Days', width: 90, type: 'number' },
    { field: 'snapshots', headerName: 'Snapshots', width: 110, type: 'number' },
    { field: 'score', headerName: 'Score', width: 90, type: 'number' },
];

const toRow = (fire: FireListItem): Row => ({
    id: fire.id,
    slug: fire.slug,
    name: fire.public_name ?? fire.official_name ?? fire.slug,
    significance: fire.significance,
    lastSeen: Date.parse(fire.last_seen_at),
    area: hectaresOf(fire.peak_area_km2),
    days: Math.round(fire.span_days),
    snapshots: fire.snapshot_count,
    status: fire.status,
    score: Math.round(fire.significance_score * 10) / 10,
});

export function QueuePage() {
    const navigate = useNavigate();
    const theme = useTheme();
    const isNarrow = useMediaQuery(theme.breakpoints.down('sm'));
    const [fires, setFires] = useState<FireListItem[]>([]);
    const [significance, setSignificance] = useState('');
    const [statuses, setStatuses] = useState<string[]>(['suggested', 'confirmed']);
    const [lastRun, setLastRun] = useState<JobRun | null>(null);

    const load = useCallback(() => {
        if (statuses.length === 0) {
            setFires([]);
            return;
        }
        fetchFires({
            significance: significance === '' ? undefined : significance,
            status: statuses,
        })
            .then(setFires)
            .catch(() => setFires([]));
    }, [significance, statuses]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        fetchLatestJobRun('fires')
            .then(setLastRun)
            .catch(() => setLastRun(null));
    }, []);

    const rows = useMemo(() => fires.map(toRow), [fires]);
    const columns = useMemo(() => buildColumns(isNarrow), [isNarrow]);

    const onRowClick = (params: GridRowParams<Row>) => {
        navigate(`/manage/fires/${params.row.slug}`);
    };

    return (
        <Box sx={{ p: 2, height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h5">Candidate fires</Typography>
            <Stack
                direction="row"
                spacing={2}
                useFlexGap
                sx={{ alignItems: 'center', flexWrap: 'wrap' }}
            >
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
                <ToggleButtonGroup
                    size="small"
                    value={statuses}
                    onChange={(_event, next: string[]) => setStatuses(next)}
                    aria-label="Status filter"
                >
                    {STATUS_FILTERS.map((status) => {
                        const meta = STATUS_META[status];
                        const Icon = meta.Icon;
                        const button = (
                            <ToggleButton
                                key={status}
                                value={status}
                                aria-label={meta.label}
                                sx={{ textTransform: 'none', gap: 0.5 }}
                            >
                                <Icon size={14} aria-hidden />
                                {!isNarrow && meta.label}
                            </ToggleButton>
                        );
                        return isNarrow ? (
                            <Tooltip key={status} title={meta.label}>
                                {button}
                            </Tooltip>
                        ) : (
                            button
                        );
                    })}
                </ToggleButtonGroup>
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
                            sorting: { sortModel: [{ field: 'lastSeen', sort: 'desc' }] },
                        }}
                    />
                </Box>
            )}
            {lastRun?.finished_at != null && (
                <Typography variant="caption" color="text.secondary">
                    Last updated {formatFull(Date.parse(lastRun.finished_at))}
                </Typography>
            )}
        </Box>
    );
}
