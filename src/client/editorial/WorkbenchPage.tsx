import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { FeatureCollection, Geometry } from 'geojson';
import { Maximize, MinusCircle, Split } from 'lucide-react';
import Autocomplete from '@mui/material/Autocomplete';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import IconButton from '@mui/material/IconButton';
import LinkMui from '@mui/material/Link';
import Tooltip from '@mui/material/Tooltip';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { FireSlider } from '../components/FireSlider';
import { MapView } from '../components/MapView';
import { useFireSnapshot } from '../components/useFireSnapshot';
import { clamp, formatDate, resolveTimepoint } from '../lib/time';
import { formatHectares } from '../lib/area';
import {
    fetchFire,
    fetchFireGeojson,
    fetchFireMembers,
    fetchFires,
    memberAuthoredAt,
    postFireMembers,
    postFireName,
    postFireStatus,
    postMerge,
    postSplit,
} from '../lib/api';
import type { FireDetail, FireListItem, FireMember } from '../lib/api';
import type { BBox } from '../lib/url';

const noop = () => undefined;

const largestFeatureBounds = (collection: FeatureCollection): BBox | null => {
    let best: { area: number; bounds: BBox } | null = null;
    for (const feature of collection.features) {
        let minLng = Infinity;
        let maxLng = -Infinity;
        let minLat = Infinity;
        let maxLat = -Infinity;
        const walk = (value: unknown): void => {
            if (!Array.isArray(value)) {
                return;
            }
            if (typeof value[0] === 'number' && typeof value[1] === 'number') {
                minLng = Math.min(minLng, value[0]);
                maxLng = Math.max(maxLng, value[0]);
                minLat = Math.min(minLat, value[1]);
                maxLat = Math.max(maxLat, value[1]);
                return;
            }
            value.forEach(walk);
        };
        const walkGeometry = (geometry: Geometry | null | undefined): void => {
            if (geometry == null) {
                return;
            }
            if (geometry.type === 'GeometryCollection') {
                geometry.geometries.forEach(walkGeometry);
                return;
            }
            walk((geometry as { coordinates?: unknown }).coordinates);
        };
        walkGeometry(feature.geometry);
        if (!Number.isFinite(minLng)) {
            continue;
        }
        const area = (maxLng - minLng) * (maxLat - minLat);
        if (best == null || area > best.area) {
            best = { area, bounds: [minLng, minLat, maxLng, maxLat] };
        }
    }
    return best?.bounds ?? null;
};

export function WorkbenchPage({
    onFireNameChange,
}: {
    onFireNameChange?: (name: string | null) => void;
} = {}) {
    const { slug = '' } = useParams();
    const navigate = useNavigate();

    const [fire, setFire] = useState<FireDetail | null>(null);
    const [members, setMembers] = useState<FireMember[]>([]);
    const [collection, setCollection] = useState<FeatureCollection | null>(null);
    const [zoomBounds, setZoomBounds] = useState<BBox | null>(null);
    const [otherFires, setOtherFires] = useState<FireListItem[]>([]);
    const [cursor, setCursor] = useState<number | null>(null);
    const [name, setName] = useState('');
    const [aliases, setAliases] = useState<string[]>([]);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [mergeOpen, setMergeOpen] = useState(false);
    const [mergeTarget, setMergeTarget] = useState<FireListItem | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    const load = useCallback(() => {
        Promise.all([fetchFire(slug), fetchFireGeojson(slug), fetchFireMembers(slug)])
            .then(([detail, geojson, memberRows]) => {
                const sorted = [...memberRows].sort(
                    (a, b) => Date.parse(memberAuthoredAt(a)) - Date.parse(memberAuthoredAt(b)),
                );
                setFire(detail);
                onFireNameChange?.(
                    detail.public_name ??
                        detail.official_name ??
                        detail.names[0]?.text ??
                        detail.slug,
                );
                setCollection(geojson);
                setMembers(sorted);
                setName(detail.public_name ?? '');
                setAliases(detail.names.filter((n) => n.source === 'editor').map((n) => n.text));
                setCursor(
                    sorted.length > 0
                        ? Date.parse(memberAuthoredAt(sorted[sorted.length - 1]))
                        : null,
                );
            })
            .catch(() => {
                setFire(null);
                onFireNameChange?.(null);
            });
    }, [slug, onFireNameChange]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        fetchFires({})
            .then(setOtherFires)
            .catch(() => setOtherFires([]));
    }, []);

    const { times, snapshot, activity } = useFireSnapshot(collection, members, cursor);

    if (fire == null || cursor == null) {
        return <Box sx={{ p: 3 }}>Loading fire…</Box>;
    }

    const currentIndex = times.length === 0 ? 0 : times.indexOf(resolveTimepoint(times, cursor));
    const stepTo = (delta: number) => {
        if (times.length === 0) {
            return;
        }
        setCursor(times[clamp(currentIndex + delta, 0, times.length - 1)]);
    };

    const saveName = async () => {
        if (name.trim().length === 0) {
            return;
        }
        await postFireName(slug, name.trim(), aliases);
        setToast('Name saved');
        load();
    };

    const setStatus = async (status: string) => {
        await postFireStatus(slug, status);
        setToast(`Marked ${status}`);
        load();
    };

    const toggleSelected = (featureId: string) => {
        setSelected((previous) => {
            const next = new Set(previous);
            if (next.has(featureId)) {
                next.delete(featureId);
            } else {
                next.add(featureId);
            }
            return next;
        });
    };

    const doSplit = async () => {
        if (selected.size === 0) {
            return;
        }
        const result = await postSplit(slug, [...selected]);
        setSelected(new Set());
        setToast(`Split into new fire (${result.id ?? 'ok'})`);
        load();
    };

    const doExclude = async () => {
        if (selected.size === 0) {
            return;
        }
        const count = selected.size;
        await postFireMembers(slug, [], [...selected]);
        setSelected(new Set());
        setToast(`Excluded ${count} member${count === 1 ? '' : 's'}`);
        load();
    };

    const doMerge = async () => {
        if (mergeTarget == null) {
            return;
        }
        await postMerge([fire.id], mergeTarget.id);
        setMergeOpen(false);
        setToast(`Merged into ${mergeTarget.public_name ?? mergeTarget.slug}`);
        navigate(`/manage/fires/${mergeTarget.slug}`);
    };

    return (
        <Box sx={{ display: 'flex', height: '100%' }}>
            <Box
                sx={{
                    flex: 1,
                    minWidth: 0,
                    position: 'relative',
                    '& .map': { position: 'absolute', inset: 0 },
                }}
            >
                <MapView
                    collection={snapshot}
                    highlights={null}
                    selectedTime={cursor}
                    initialBounds={null}
                    zoomBounds={zoomBounds}
                    onBoundsChange={noop}
                />
            </Box>

            <Paper
                square
                elevation={3}
                sx={{
                    width: 420,
                    p: 2,
                    overflow: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                }}
            >
                <Box>
                    <Typography variant="h6">{fire.public_name ?? fire.slug}</Typography>
                    <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
                        <Chip size="small" label={fire.significance} />
                        <Chip
                            size="small"
                            variant="outlined"
                            label={formatHectares(fire.peak_area_km2)}
                        />
                        <Chip
                            size="small"
                            variant="outlined"
                            label={`${fire.snapshot_count} snapshots`}
                        />
                        <Chip size="small" variant="outlined" label={fire.status} />
                        {fire.editor_owned === 1 && (
                            <Chip size="small" color="info" label="Editor-owned" />
                        )}
                    </Stack>
                    <Stack direction="row" spacing={1} sx={{ mt: 1, alignItems: 'center' }}>
                        <Button
                            component={Link}
                            to={`/fires/${fire.slug}`}
                            size="small"
                            variant="outlined"
                        >
                            View
                        </Button>
                        <Tooltip title="Zoom to fire">
                            <span>
                                <IconButton
                                    size="small"
                                    aria-label="Zoom to fire"
                                    disabled={collection == null}
                                    onClick={() => {
                                        if (collection == null) {
                                            return;
                                        }
                                        const bounds = largestFeatureBounds(collection);
                                        if (bounds != null) {
                                            setZoomBounds([...bounds]);
                                        }
                                    }}
                                >
                                    <Maximize size={16} aria-hidden />
                                </IconButton>
                            </span>
                        </Tooltip>
                    </Stack>
                </Box>

                <Divider />

                <Stack spacing={1}>
                    <TextField
                        label="Public name"
                        size="small"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                    />
                    <Autocomplete
                        multiple
                        freeSolo
                        size="small"
                        options={fire.names.map((n) => n.text)}
                        value={aliases}
                        onChange={(_, value) => setAliases(value as string[])}
                        renderInput={(params) => <TextField {...params} label="Aliases" />}
                    />
                    <Stack direction="row" spacing={1}>
                        <Button variant="contained" size="small" onClick={saveName}>
                            Save name
                        </Button>
                        <Button size="small" onClick={() => setStatus('confirmed')}>
                            Confirm
                        </Button>
                        <Button
                            size="small"
                            color="warning"
                            onClick={() => setStatus('insignificant')}
                        >
                            Mark insignificant
                        </Button>
                    </Stack>
                </Stack>

                <Divider />

                <Stack direction="row" spacing={1}>
                    <Button size="small" variant="outlined" onClick={() => setMergeOpen(true)}>
                        Merge into…
                    </Button>
                </Stack>

                <Box>
                    <Typography variant="subtitle2">Timeline</Typography>
                    <Stack direction="row" spacing={1} sx={{ my: 1 }}>
                        <Button
                            size="small"
                            variant="outlined"
                            disabled={currentIndex === 0}
                            onClick={() => stepTo(-1)}
                        >
                            ◀ Prev
                        </Button>
                        <Button
                            size="small"
                            variant="outlined"
                            disabled={currentIndex >= times.length - 1}
                            onClick={() => stepTo(1)}
                        >
                            Next ▶
                        </Button>
                    </Stack>
                    <FireSlider
                        times={times}
                        value={cursor}
                        onChange={setCursor}
                        activity={activity}
                    />
                </Box>

                <Box>
                    <Typography variant="subtitle2">Names seen</Typography>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                        {fire.names.map((n) => (
                            <Chip
                                key={`${n.text}-${n.source}`}
                                size="small"
                                variant={n.source === 'editor' ? 'filled' : 'outlined'}
                                label={n.text}
                            />
                        ))}
                    </Box>
                </Box>

                <Box>
                    <Stack
                        direction="row"
                        sx={{ alignItems: 'center', justifyContent: 'space-between' }}
                    >
                        <Typography variant="subtitle2">Members ({members.length})</Typography>
                        <Stack direction="row" spacing={0.5}>
                            <Tooltip
                                title={
                                    selected.size === 0
                                        ? 'Select members to split into a new fire'
                                        : `Split ${selected.size} selected member${selected.size === 1 ? '' : 's'} into a new fire`
                                }
                            >
                                <span>
                                    <IconButton
                                        size="small"
                                        aria-label="Split selected members into a new fire"
                                        disabled={selected.size === 0}
                                        onClick={doSplit}
                                    >
                                        <Split size={16} aria-hidden />
                                    </IconButton>
                                </span>
                            </Tooltip>
                            <Tooltip
                                title={
                                    selected.size === 0
                                        ? 'Select members to remove from this fire'
                                        : `Remove ${selected.size} selected member${selected.size === 1 ? '' : 's'} from this fire`
                                }
                            >
                                <span>
                                    <IconButton
                                        size="small"
                                        color="warning"
                                        aria-label="Remove selected members from this fire"
                                        disabled={selected.size === 0}
                                        onClick={doExclude}
                                    >
                                        <MinusCircle size={16} aria-hidden />
                                    </IconButton>
                                </span>
                            </Tooltip>
                        </Stack>
                    </Stack>
                    <List dense sx={{ maxHeight: 200, overflow: 'auto' }}>
                        {members.map((m) => (
                            <ListItem key={m.feature_id} disablePadding>
                                <FormControlLabel
                                    control={
                                        <Checkbox
                                            size="small"
                                            checked={selected.has(m.feature_id)}
                                            onChange={() => toggleSelected(m.feature_id)}
                                        />
                                    }
                                    label={
                                        <Typography variant="caption">
                                            {m.location ?? 'Unnamed'} —{' '}
                                            {formatDate(Date.parse(memberAuthoredAt(m)))}
                                        </Typography>
                                    }
                                />
                            </ListItem>
                        ))}
                    </List>
                </Box>

                <Box>
                    <Typography variant="subtitle2">History</Typography>
                    <List dense>
                        {fire.events.map((event) => (
                            <ListItem key={`${event.id}`} disablePadding>
                                <ListItemText
                                    primary={`${event.kind} — ${event.actor_id ?? 'editor (unattributed)'}`}
                                    secondary={`${formatDate(Date.parse(event.at))} ${event.detail ?? ''}`}
                                />
                            </ListItem>
                        ))}
                    </List>
                </Box>

                <Box>
                    <Typography variant="subtitle2">References</Typography>
                    {fire.press.length === 0 && (
                        <Typography variant="caption" color="text.secondary">
                            No references yet.
                        </Typography>
                    )}
                    <List dense>
                        {fire.press.map((p) => (
                            <ListItem key={p.url} disablePadding>
                                <ListItemText
                                    primary={
                                        <LinkMui href={p.url} target="_blank" rel="noreferrer">
                                            {p.title}
                                        </LinkMui>
                                    }
                                    secondary={`${p.publisher ?? ''} ${p.relevance != null ? `· ${Math.round(p.relevance * 100)}%` : ''}`}
                                />
                            </ListItem>
                        ))}
                    </List>
                </Box>
            </Paper>

            <Dialog open={mergeOpen} onClose={() => setMergeOpen(false)} fullWidth>
                <DialogTitle>Merge this fire into…</DialogTitle>
                <DialogContent>
                    <Autocomplete
                        options={otherFires.filter((f) => f.id !== fire.id)}
                        getOptionLabel={(option) => option.public_name ?? option.slug}
                        onChange={(_, value) => setMergeTarget(value)}
                        renderInput={(params) => <TextField {...params} label="Target fire" />}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setMergeOpen(false)}>Cancel</Button>
                    <Button variant="contained" disabled={mergeTarget == null} onClick={doMerge}>
                        Merge
                    </Button>
                </DialogActions>
            </Dialog>

            <Snackbar
                open={toast != null}
                autoHideDuration={4000}
                onClose={() => setToast(null)}
                message={toast ?? ''}
            />
        </Box>
    );
}
