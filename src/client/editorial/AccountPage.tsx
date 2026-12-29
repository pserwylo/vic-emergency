import { FormEvent, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { changePassword } from '../lib/api';

export function AccountPage() {
    const [currentPassword, setCurrentPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [message, setMessage] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setMessage(null);
        setError(null);
        if (newPassword !== confirm) {
            setError('New passwords do not match');
            return;
        }
        try {
            await changePassword(currentPassword, newPassword);
            setCurrentPassword('');
            setNewPassword('');
            setConfirm('');
            setMessage('Password changed');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not change password');
        }
    };

    return (
        <Box sx={{ p: 2, maxWidth: 420 }}>
            <Paper component="form" onSubmit={submit} sx={{ p: 3 }}>
                <Stack spacing={2}>
                    <Typography variant="h5">Change password</Typography>
                    {error != null && <Alert severity="error">{error}</Alert>}
                    {message != null && <Alert severity="success">{message}</Alert>}
                    <TextField
                        label="Current password"
                        type="password"
                        value={currentPassword}
                        onChange={(e) => setCurrentPassword(e.target.value)}
                        autoComplete="current-password"
                    />
                    <TextField
                        label="New password"
                        type="password"
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        autoComplete="new-password"
                        helperText="At least 12 characters"
                    />
                    <TextField
                        label="Confirm new password"
                        type="password"
                        value={confirm}
                        onChange={(e) => setConfirm(e.target.value)}
                        autoComplete="new-password"
                    />
                    <Button type="submit" variant="contained">
                        Change password
                    </Button>
                </Stack>
            </Paper>
        </Box>
    );
}
