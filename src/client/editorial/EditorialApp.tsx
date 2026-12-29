import { useEffect, useState } from 'react';
import {
    AppBar,
    Box,
    Breadcrumbs,
    Button,
    CssBaseline,
    Link as MuiLink,
    Menu,
    MenuItem,
    Toolbar,
    Typography,
    createTheme,
    ThemeProvider,
    useMediaQuery,
} from '@mui/material';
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

type Crumb = { label: string; to?: string };

export default function EditorialApp() {
    const location = useLocation();
    const isNarrow = useMediaQuery(theme.breakpoints.down('sm'));
    const [user, setUser] = useState<AuthUser | null | undefined>(undefined);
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

    const adminLinks = (
        <>
            <MuiLink
                component={RouterLink}
                to="/manage/jobs"
                variant="body2"
                underline="hover"
                sx={{ color: 'common.white' }}
            >
                Import log
            </MuiLink>
            <MuiLink
                component={RouterLink}
                to="/manage/users"
                variant="body2"
                underline="hover"
                sx={{ color: 'common.white' }}
            >
                Users
            </MuiLink>
        </>
    );

    return (
        <ThemeProvider theme={theme}>
            <CssBaseline />
            <Box sx={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
                <AppBar position="static" color="primary" enableColorOnDark>
                    <Toolbar variant="dense" sx={{ gap: 2 }}>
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
                        {user.role === 'admin' && !isNarrow && adminLinks}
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
                            {user.role === 'admin' && isNarrow && (
                                <>
                                    <MenuItem
                                        component={RouterLink}
                                        to="/manage/jobs"
                                        onClick={() => setUserMenu(null)}
                                    >
                                        Import log
                                    </MenuItem>
                                    <MenuItem
                                        component={RouterLink}
                                        to="/manage/users"
                                        onClick={() => setUserMenu(null)}
                                    >
                                        Users
                                    </MenuItem>
                                </>
                            )}
                            <MenuItem
                                component={RouterLink}
                                to="/manage/account"
                                onClick={() => setUserMenu(null)}
                            >
                                Account
                            </MenuItem>
                            <MenuItem
                                component={RouterLink}
                                to="/"
                                target="_blank"
                                rel="noreferrer"
                                onClick={() => setUserMenu(null)}
                            >
                                View public site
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
        </ThemeProvider>
    );
}
