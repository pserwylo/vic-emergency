import { FormEvent, useCallback, useEffect, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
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
import {
    createUser,
    fetchUsers,
    resetUserPassword,
    setUserDisabled,
    setUserRole,
} from '../lib/api';
import type { AuthUser } from '../lib/api';

export function UsersPage({ currentUser }: { currentUser: AuthUser }) {
    const [users, setUsers] = useState<AuthUser[]>([]);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState<'editor' | 'admin'>('editor');
    const [error, setError] = useState<string | null>(null);
    const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
    const [resetPassword, setResetPassword] = useState('');

    const load = useCallback(() => {
        fetchUsers()
            .then(setUsers)
            .catch((e: unknown) =>
                setError(e instanceof Error ? e.message : 'Could not load users'),
            );
    }, []);

    useEffect(() => {
        load();
    }, [load]);

    const create = async (event: FormEvent) => {
        event.preventDefault();
        setError(null);
        try {
            await createUser(username, password, role);
            setUsername('');
            setPassword('');
            setRole('editor');
            load();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not create user');
        }
    };

    const changeRole = async (user: AuthUser, next: 'editor' | 'admin') => {
        setError(null);
        try {
            await setUserRole(user.id, next);
            load();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not change role');
        }
    };

    const toggleDisabled = async (user: AuthUser) => {
        setError(null);
        try {
            await setUserDisabled(user.id, user.disabled_at == null);
            load();
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not update user');
        }
    };

    const submitReset = async () => {
        if (resetTarget == null) {
            return;
        }
        setError(null);
        try {
            await resetUserPassword(resetTarget.id, resetPassword);
            setResetTarget(null);
            setResetPassword('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not reset password');
        }
    };

    return (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Typography variant="h5">Users</Typography>
            {error != null && <Alert severity="error">{error}</Alert>}
            <Paper component="form" onSubmit={create} sx={{ p: 2 }}>
                <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <TextField
                        size="small"
                        label="Username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                    />
                    <TextField
                        size="small"
                        label="Initial password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                    />
                    <TextField
                        select
                        size="small"
                        label="Role"
                        value={role}
                        onChange={(e) => setRole(e.target.value as 'editor' | 'admin')}
                        sx={{ width: 120 }}
                    >
                        <MenuItem value="editor">Editor</MenuItem>
                        <MenuItem value="admin">Admin</MenuItem>
                    </TextField>
                    <Button type="submit" variant="contained">
                        Add user
                    </Button>
                </Stack>
            </Paper>
            <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                    <TableHead>
                        <TableRow>
                            <TableCell>Username</TableCell>
                            <TableCell>Role</TableCell>
                            <TableCell>Status</TableCell>
                            <TableCell align="right">Actions</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {users.map((user) => (
                            <TableRow key={user.id}>
                                <TableCell>
                                    {user.username}
                                    {user.id === currentUser.id ? ' (you)' : ''}
                                </TableCell>
                                <TableCell>
                                    <TextField
                                        select
                                        size="small"
                                        value={user.role}
                                        onChange={(e) =>
                                            void changeRole(
                                                user,
                                                e.target.value as 'editor' | 'admin',
                                            )
                                        }
                                        sx={{ width: 110 }}
                                    >
                                        <MenuItem value="editor">Editor</MenuItem>
                                        <MenuItem value="admin">Admin</MenuItem>
                                    </TextField>
                                </TableCell>
                                <TableCell>
                                    {user.disabled_at == null ? 'Active' : 'Disabled'}
                                </TableCell>
                                <TableCell align="right">
                                    <Stack
                                        direction="row"
                                        spacing={1}
                                        sx={{ justifyContent: 'flex-end' }}
                                    >
                                        <Button
                                            size="small"
                                            onClick={() => {
                                                setResetTarget(user);
                                                setResetPassword('');
                                            }}
                                        >
                                            Reset password
                                        </Button>
                                        <Button
                                            size="small"
                                            color={user.disabled_at == null ? 'warning' : 'primary'}
                                            onClick={() => void toggleDisabled(user)}
                                        >
                                            {user.disabled_at == null ? 'Disable' : 'Enable'}
                                        </Button>
                                    </Stack>
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
            <Dialog open={resetTarget != null} onClose={() => setResetTarget(null)}>
                <DialogTitle>Reset password for {resetTarget?.username}</DialogTitle>
                <DialogContent>
                    <TextField
                        autoFocus
                        fullWidth
                        margin="dense"
                        type="password"
                        label="New password"
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                    />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setResetTarget(null)}>Cancel</Button>
                    <Button variant="contained" onClick={() => void submitReset()}>
                        Reset
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
