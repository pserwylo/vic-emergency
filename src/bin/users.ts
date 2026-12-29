import { db } from '../db';
import {
    createUser,
    listUsers,
    normalizeUsername,
    setUserDisabled,
    setUserPassword,
    setUserRole,
} from '../auth';

const usage = `Usage:
  users add <username> [--role editor|admin]
  users list
  users reset-password <username>
  users set-role <username> <editor|admin>
  users disable <username>
  users enable <username>`;

const readHidden = (prompt: string): Promise<string> =>
    new Promise((resolve, reject) => {
        if (!process.stdin.isTTY) {
            let value = '';
            process.stdin.setEncoding('utf8');
            process.stdin.on('data', (chunk: string) => {
                value += chunk;
            });
            process.stdin.on('end', () => resolve(value.trim()));
            process.stdin.on('error', reject);
            process.stdin.resume();
            return;
        }
        process.stdout.write(prompt);
        process.stdin.setRawMode(true);
        process.stdin.resume();
        process.stdin.setEncoding('utf8');
        let value = '';
        const finish = () => {
            process.stdin.setRawMode(false);
            process.stdin.pause();
            process.stdin.removeListener('data', onData);
            process.stdout.write('\n');
            resolve(value);
        };
        const onData = (chunk: string) => {
            for (const char of chunk) {
                if (char === '\u0003') {
                    process.stdin.setRawMode(false);
                    process.stdin.pause();
                    reject(new Error('Cancelled'));
                    return;
                }
                if (char === '\r' || char === '\n') {
                    finish();
                    return;
                }
                if (char === '\u007f' || char === '\b') {
                    value = value.slice(0, -1);
                    continue;
                }
                value += char;
            }
        };
        process.stdin.on('data', onData);
    });

const findUserId = async (usernameInput: string): Promise<string> => {
    const username = normalizeUsername(usernameInput);
    const user = await db
        .selectFrom('user')
        .select('id')
        .where('username', '=', username)
        .executeTakeFirst();
    if (user == null) {
        throw new Error(`User not found: ${username}`);
    }
    return user.id;
};

const run = async () => {
    const [command, ...args] = process.argv.slice(2);
    if (command === 'add') {
        const username = args.find((arg) => !arg.startsWith('--'));
        const roleIndex = args.indexOf('--role');
        const role = roleIndex >= 0 ? args[roleIndex + 1] : 'editor';
        if (username == null || role == null) {
            throw new Error(usage);
        }
        const password = await readHidden('Password: ');
        if (process.stdin.isTTY) {
            const confirm = await readHidden('Confirm password: ');
            if (password !== confirm) {
                throw new Error('Passwords do not match');
            }
        }
        const user = await createUser(username, password, role);
        console.log(`Created ${user.role} ${user.username}`);
    } else if (command === 'list') {
        for (const user of await listUsers()) {
            console.log(
                `${user.username}\t${user.role}\t${user.disabled_at == null ? 'active' : 'disabled'}`,
            );
        }
    } else if (command === 'reset-password' && args[0] != null) {
        const id = await findUserId(args[0]);
        const password = await readHidden('New password: ');
        if (process.stdin.isTTY) {
            const confirm = await readHidden('Confirm password: ');
            if (password !== confirm) {
                throw new Error('Passwords do not match');
            }
        }
        await setUserPassword(id, password);
        console.log(`Password reset for ${normalizeUsername(args[0])}`);
    } else if (command === 'set-role' && args[0] != null && args[1] != null) {
        const id = await findUserId(args[0]);
        const user = await setUserRole(id, args[1]);
        console.log(`${user.username} is now ${user.role}`);
    } else if ((command === 'disable' || command === 'enable') && args[0] != null) {
        const id = await findUserId(args[0]);
        const user = await setUserDisabled(id, command === 'disable');
        console.log(`${user.username} is now ${user.disabled_at == null ? 'active' : 'disabled'}`);
    } else {
        throw new Error(usage);
    }
};

run()
    .catch((error: unknown) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exitCode = 1;
    })
    .finally(() => {
        void db.destroy();
    });
