import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { FeatureCollection } from 'geojson';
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
import LinkMui from '@mui/material/Link';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Paper from '@mui/material/Paper';
import Snackbar from '@mui/material/Snackbar';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { MapView } from '../components/MapView';
import { formatDate } from '../lib/time';
import {
    fetchFire,
    fetchFireGeojson,
    fetchFireMembers,
    fetchFires,
    postFireName,
    postFireStatus,
    postMerge,
    postSplit,
} from '../lib/api';
import type { FireDetail, FireListItem, FireMember } from '../lib/api';

const noop = () => undefined;

export function WorkbenchPage() {
    const { slug = '' } = useParams();
    const navigate = useNavigate();

    const [fire, setFire] = useState<FireDetail | null>(null);
    const [members, setMembers] = useState<FireMember[]>([]);
    const [collection, setCollection] = useState<FeatureCollection | null>(null);
    const [otherFires, setOtherFires] = useState<FireListItem[]>([]);
    const [index, setIndex] = useState(0);
    const [name, setName] = useState('');
    const [aliases, setAliases] = useState<string[]>([]);
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [mergeOpen, setMergeOpen] = useState(false);
    const [mergeTarget, setMergeTarget] = useState<FireListItem | null>(null);
    const [toast, setToast] = useState<string | null>(null);

    const load = useCallback(() => {
        Promise.all([fetchFire(slug), fetchFireGeojson(slug), fetchFireMembers(slug)])
            .then(([detail, geojson, memberRows]) => {
                setFire(detail);
                setCollection(geojson);
                setMembers(memberRows);
                setName(detail.public_name ?? '');
                setAliases(detail.names.filter((n) => n.source === 'editor').map((n) => n.text));
                setIndex(Math.max(0, memberRows.length - 1));
            })
            .catch(() => setFire(null));
    }, [slug]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        fetchFires({})
            .then(setOtherFires)
            .catch(() => setOtherFires([]));
    }, []);

    const times = useMemo(
        () => members.map((m) => Date.parse(m.created_at)).sort((a, b) => a - b),
        [members],
    );
    const selectedTime = times[index] ?? 0;

    const filtered = useMemo<FeatureCollection | null>(() => {
        if (collection == null) {
            return null;
        }
        return {
            type: 'FeatureCollection',
            features: collection.features.filter((feature) => {
                const changedAt = (feature.properties as { changedAt?: string } | null)?.changedAt;
                const time = changedAt == null ? NaN : Date.parse(changedAt);
                return Number.isNaN(time) || time <= selectedTime;
            }),
        };
    }, [collection, selectedTime]);

    if (fire == null) {
        return <Box sx={{ p: 3 }}>Loading fire…</Box>;
    }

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

    const doMerge = async () => {
        if (mergeTarget == null) {
            return;
        }
        await postMerge([fire.id], mergeTarget.id);
        setMergeOpen(false);
        setToast(`Merged into ${mergeTarget.public_name ?? mergeTarget.slug}`);
        navigate(`/editorial/fires/${mergeTarget.slug}`);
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
                {filtered != null && (
                    <MapView
                        collection={filtered}
                        highlights={null}
                        selectedTime={selectedTime}
                        initialBounds={null}
                        onBoundsChange={noop}
                    />
                )}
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
                            label={`${Math.round(fire.peak_area_km2).toLocaleString()} km²`}
                        />
                        <Chip
                            size="small"
                            variant="outlined"
                            label={`${fire.snapshot_count} snapshots`}
                        />
                        <Chip size="small" variant="outlined" label={fire.status} />
                    </Stack>
                    <Button
                        component={Link}
                        to={`/fires/${fire.slug}`}
                        size="small"
                        variant="outlined"
                        sx={{ mt: 1 }}
                    >
                        View
                    </Button>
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
                    <Button
                        size="small"
                        variant="outlined"
                        disabled={selected.size === 0}
                        onClick={doSplit}
                    >
                        Split selected ({selected.size})
                    </Button>
                </Stack>

                <Box>
                    <Typography variant="subtitle2">Timeline</Typography>
                    <Typography variant="caption">{formatDate(selectedTime)}</Typography>
                    <input
                        type="range"
                        style={{ width: '100%' }}
                        min={0}
                        max={Math.max(0, times.length - 1)}
                        value={index}
                        onChange={(e) => setIndex(Number(e.target.value))}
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
                    <Typography variant="subtitle2">Members ({members.length})</Typography>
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
                                            {formatDate(Date.parse(m.created_at))}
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
