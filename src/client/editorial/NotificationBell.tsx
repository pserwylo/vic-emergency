import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Badge from '@mui/material/Badge';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Popover from '@mui/material/Popover';
import Typography from '@mui/material/Typography';
import CloseIcon from '@mui/icons-material/Close';
import NotificationsIcon from '@mui/icons-material/Notifications';
import { dismissNotification, fetchNotifications, markNotificationRead } from '../lib/api';
import type { NotificationItem, NotificationsResponse } from '../lib/api';
import { formatFull } from '../lib/time';

const emptyState: NotificationsResponse = { unread: [], recent: [] };

const labelOf = (item: NotificationItem) => item.public_name ?? item.official_name ?? item.slug;

const describe = (item: NotificationItem): string => {
    if (item.kind === 'new-fire') {
        return 'New suggested fire';
    }
    if (item.feature_count > 1) {
        return `${item.feature_count} new snapshots added`;
    }
    return 'New snapshot added';
};

export function NotificationBell() {
    const navigate = useNavigate();
    const [data, setData] = useState<NotificationsResponse>(emptyState);
    const [anchor, setAnchor] = useState<HTMLElement | null>(null);

    const load = () => {
        fetchNotifications()
            .then(setData)
            .catch(() => setData(emptyState));
    };

    useEffect(() => {
        load();
    }, []);

    const openItem = (item: NotificationItem, unread: boolean) => {
        setAnchor(null);
        if (unread) {
            setData((prev) => ({
                unread: prev.unread.filter((entry) => entry.id !== item.id),
                recent: [{ ...item, read_at: new Date().toISOString() }, ...prev.recent].slice(
                    0,
                    10,
                ),
            }));
            void markNotificationRead(item.id).catch(load);
        }
        navigate(`/editorial/fires/${item.slug}`);
    };

    const dismiss = (item: NotificationItem) => {
        setData((prev) => ({
            unread: prev.unread.filter((entry) => entry.id !== item.id),
            recent: prev.recent.filter((entry) => entry.id !== item.id),
        }));
        void dismissNotification(item.id).catch(load);
    };

    const renderItems = (items: NotificationItem[], unread: boolean) =>
        items.map((item) => (
            <ListItem
                key={item.id}
                disablePadding
                secondaryAction={
                    <IconButton
                        edge="end"
                        size="small"
                        aria-label="Dismiss notification"
                        onClick={() => dismiss(item)}
                    >
                        <CloseIcon fontSize="small" />
                    </IconButton>
                }
            >
                <ListItemButton
                    onClick={() => openItem(item, unread)}
                    sx={{ pr: 5, alignItems: 'flex-start' }}
                >
                    <ListItemText
                        primary={
                            <Typography variant="body2" sx={{ fontWeight: unread ? 600 : 400 }}>
                                {labelOf(item)}
                            </Typography>
                        }
                        secondary={`${describe(item)} · ${formatFull(Date.parse(item.created_at))}`}
                    />
                </ListItemButton>
            </ListItem>
        ));

    return (
        <>
            <IconButton
                size="small"
                color="inherit"
                aria-label={`Notifications (${data.unread.length} unread)`}
                onClick={(event) => setAnchor(event.currentTarget)}
            >
                <Badge badgeContent={data.unread.length} color="error">
                    <NotificationsIcon fontSize="small" />
                </Badge>
            </IconButton>
            <Popover
                open={anchor != null}
                anchorEl={anchor}
                onClose={() => setAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
                <Box sx={{ width: 360, maxWidth: '90vw', maxHeight: 440, overflow: 'auto', py: 1 }}>
                    {data.unread.length === 0 && data.recent.length === 0 ? (
                        <Typography variant="body2" color="text.secondary" sx={{ px: 2, py: 1 }}>
                            No notifications yet.
                        </Typography>
                    ) : (
                        <>
                            {data.unread.length > 0 && (
                                <>
                                    <Typography variant="overline" sx={{ px: 2 }}>
                                        Unread
                                    </Typography>
                                    <List dense disablePadding>
                                        {renderItems(data.unread, true)}
                                    </List>
                                </>
                            )}
                            {data.recent.length > 0 && (
                                <>
                                    <Typography
                                        variant="overline"
                                        sx={{ px: 2, pt: data.unread.length > 0 ? 1 : 0 }}
                                    >
                                        Recent
                                    </Typography>
                                    <List dense disablePadding>
                                        {renderItems(data.recent, false)}
                                    </List>
                                </>
                            )}
                        </>
                    )}
                </Box>
            </Popover>
        </>
    );
}
