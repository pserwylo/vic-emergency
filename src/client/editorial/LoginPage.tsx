import { FormEvent, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { login } from '../lib/api';
import type { AuthUser } from '../lib/api';

export function LoginPage({ onLogin }: { onLogin: (user: AuthUser) => void }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
            const result = await login(username, password);
            onLogin(result.user);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Login failed');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
            <Paper component="form" onSubmit={submit} sx={{ p: 3, width: 340 }} elevation={2}>
                <Stack spacing={2}>
                    <Typography variant="h5">Fire management sign in</Typography>
                    {error != null && <Alert severity="error">{error}</Alert>}
                    <TextField
                        label="Username"
                        value={username}
                        onChange={(e) => setUsername(e.target.value)}
                        autoFocus
                        autoComplete="username"
                        size="small"
                    />
                    <TextField
                        label="Password"
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        size="small"
                    />
                    <Button type="submit" variant="contained" disabled={busy}>
                        Sign in
                    </Button>
                </Stack>
            </Paper>
        </Box>
    );
}
