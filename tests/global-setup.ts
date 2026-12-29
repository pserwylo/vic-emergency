import { rm } from 'node:fs/promises';

const paths = [
    '/tmp/vic-emergency-vitest.sqlite',
    '/tmp/vic-emergency-vitest.sqlite-shm',
    '/tmp/vic-emergency-vitest.sqlite-wal',
];

const clean = async () => {
    await Promise.all(paths.map((path) => rm(path, { force: true })));
};

export default async function setup() {
    await clean();
    return clean;
}
