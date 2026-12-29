import { useEffect, useState } from 'react';
import {
    AppBar,
    Box,
    Breadcrumbs,
    Button,
    CssBaseline,
    Drawer,
    IconButton,
    Link as MuiLink,
    List,
    ListItemButton,
    ListItemText,
    Menu,
    MenuItem,
    Toolbar,
    Typography,
    createTheme,
    ThemeProvider,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import { Link as RouterLink, Route, Routes, useLocation } from 'react-router-dom';
import { AccountPage } from './AccountPage';
import { JobsPage } from './JobsPage';
import { LoginPage } from './LoginPage';
import { NotificationBell } from './NotificationBell';
import { QueuePage } from './QueuePage';
import { UsersPage } from './UsersPage';
import { WorkbenchPage } from './WorkbenchPage';
import { fetchMe, logout } from '../lib/api';
import type { AuthUser } from '../lib/api';

const theme = createTheme({
    palette: { mode: 'light' },
});

const drawerWidth = 220;

type Crumb = { label: string; to?: string };

function NavigationList({ user, onNavigate }: { user: AuthUser; onNavigate: () => void }) {
    const location = useLocation();
    const onQueue =
        location.pathname === '/manage' || location.pathname.startsWith('/manage/fires/');

    return (
        <List dense sx={{ px: 1, py: 1 }}>
            <ListItemButton
                component={RouterLink}
                to="/manage"
                selected={onQueue}
                onClick={onNavigate}
            >
                <ListItemText primary="Candidate fires" />
            </ListItemButton>
            {user.role === 'admin' && (
                <>
                    <Typography
                        variant="overline"
                        color="text.secondary"
                        sx={{ px: 1.5, pt: 1.5, display: 'block' }}
                    >
                        Administration
                    </Typography>
                    <ListItemButton
                        component={RouterLink}
                        to="/manage/jobs"
                        selected={location.pathname === '/manage/jobs'}
                        onClick={onNavigate}
                    >
                        <ListItemText primary="Import log" />
                    </ListItemButton>
                    <ListItemButton
                        component={RouterLink}
                        to="/manage/users"
                        selected={location.pathname === '/manage/users'}
                        onClick={onNavigate}
                    >
                        <ListItemText primary="Users" />
                    </ListItemButton>
                </>
            )}
        </List>
    );
}

export default function EditorialApp() {
    const location = useLocation();
    const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
    const [mobileOpen, setMobileOpen] = useState(false);
    const [userMenu, setUserMenu] = useState<HTMLElement | null>(null);
    const [fireName, setFireName] = useState<string | null>(null);

    useEffect(() => {
        fetchMe()
            .then((result) => setUser(result.user))
            .catch(() => setUser(null));
    }, []);

    useEffect(() => {
        if (!location.pathname.startsWith('/manage/fires/')) {
            setFireName(null);
        }
    }, [location.pathname]);

    if (user === undefined) {
        return <div className="app-message">Loading…</div>;
    }
    if (user == null) {
        return <LoginPage onLogin={setUser} />;
    }

    const signOut = async () => {
        await logout();
        setUser(null);
    };

    const crumbs: Crumb[] = (() => {
        const path = location.pathname;
        if (path.startsWith('/manage/fires/')) {
            const slug = decodeURIComponent(path.slice('/manage/fires/'.length));
            return [
                { label: 'Vic Fires', to: '/manage' },
                { label: 'Candidate fires', to: '/manage' },
                { label: fireName ?? slug },
            ];
        }
        if (path === '/manage/jobs') {
            return [{ label: 'Vic Fires', to: '/manage' }, { label: 'Import log' }];
        }
        if (path === '/manage/users') {
            return [{ label: 'Vic Fires', to: '/manage' }, { label: 'Users' }];
        }
        if (path === '/manage/account') {
            return [{ label: 'Vic Fires', to: '/manage' }, { label: 'Account' }];
        }
        return [{ label: 'Vic Fires', to: '/manage' }, { label: 'Candidate fires' }];
    })();

    const drawer = (
        <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box sx={{ flex: 1 }}>
                <NavigationList user={user} onNavigate={() => setMobileOpen(false)} />
            </Box>
            <Box sx={{ px: 2, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
                <MuiLink
                    component={RouterLink}
                    to="/"
                    target="_blank"
                    rel="noreferrer"
                    variant="body2"
                >
                    View public site
                </MuiLink>
            </Box>
        </Box>
    );

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
                <AppBar position="static" color="primary" enableColorOnDark>
                    <Toolbar variant="dense" sx={{ gap: 1.5 }}>
                        <IconButton
                            color="inherit"
                            edge="start"
                            aria-label="Open navigation"
                            onClick={() => setMobileOpen(true)}
                            sx={{ display: { xs: 'inline-flex', md: 'none' } }}
                        >
                            <MenuIcon fontSize="small" />
                        </IconButton>
                        <Breadcrumbs
                            aria-label="Breadcrumb"
                            sx={{
                                flexGrow: 1,
                                color: 'common.white',
                                '& .MuiBreadcrumbs-separator': { color: 'rgba(255,255,255,0.7)' },
                            }}
                        >
                            {crumbs.map((crumb) =>
                                crumb.to == null ? (
                                    <Typography
                                        key={crumb.label}
                                        variant="body2"
                                        sx={{ color: 'common.white' }}
                                    >
                                        {crumb.label}
                                    </Typography>
                                ) : (
                                    <MuiLink
                                        key={crumb.label}
                                        component={RouterLink}
                                        to={crumb.to}
                                        variant="body2"
                                        underline="hover"
                                        sx={{ color: 'common.white' }}
                                    >
                                        {crumb.label}
                                    </MuiLink>
                                ),
                            )}
                        </Breadcrumbs>
                        <NotificationBell />
                        <Button
                            size="small"
                            color="inherit"
                            onClick={(event) => setUserMenu(event.currentTarget)}
                        >
                            {user.username}
                        </Button>
                        <Menu
                            anchorEl={userMenu}
                            open={userMenu != null}
                            onClose={() => setUserMenu(null)}
                            anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                            transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                        >
                            <MenuItem
                                component={RouterLink}
                                to="/manage/account"
                                onClick={() => setUserMenu(null)}
                            >
                                Account
                            </MenuItem>
                            <MenuItem
                                onClick={() => {
                                    setUserMenu(null);
                                    void signOut();
                                }}
                            >
                                Sign out
                            </MenuItem>
                        </Menu>
                    </Toolbar>
                </AppBar>
                <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
                    <Drawer
                        variant="permanent"
                        sx={{
                            width: drawerWidth,
                            flexShrink: 0,
                            display: { xs: 'none', md: 'block' },
                            '& .MuiDrawer-paper': {
                                width: drawerWidth,
                                boxSizing: 'border-box',
                                position: 'relative',
                            },
                        }}
                    >
                        {drawer}
                    </Drawer>
                    <Drawer
                        variant="temporary"
                        open={mobileOpen}
                        onClose={() => setMobileOpen(false)}
                        sx={{
                            display: { xs: 'block', md: 'none' },
                            '& .MuiDrawer-paper': { width: drawerWidth, boxSizing: 'border-box' },
                        }}
                    >
                        {drawer}
                    </Drawer>
                    <Box sx={{ flex: 1, minWidth: 0, minHeight: 0, overflow: 'auto' }}>
                        <Routes>
                            <Route index element={<QueuePage />} />
                            <Route path="account" element={<AccountPage />} />
                            <Route
                                path="jobs"
                                element={
                                    user.role === 'admin' ? (
                                        <JobsPage />
                                    ) : (
                                        <Box sx={{ p: 2 }}>Admin access required.</Box>
                                    )
                                }
                            />
                            <Route
                                path="users"
                                element={
                                    user.role === 'admin' ? (
                                        <UsersPage currentUser={user} />
                                    ) : (
                                        <Box sx={{ p: 2 }}>Admin access required.</Box>
                                    )
                                }
                            />
                            <Route
                                path="fires/:slug"
                                element={<WorkbenchPage onFireNameChange={setFireName} />}
                            />
                        </Routes>
                    </Box>
                </Box>
            </Box>
        </ThemeProvider>
    );
}
