import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'node',
        include: ['tests/**/*.test.ts'],
        fileParallelism: false,
        globalSetup: ['./tests/global-setup.ts'],
        env: {
            NODE_ENV: 'test',
            VIC_DB_PATH: '/tmp/vic-emergency-vitest.sqlite',
        },
    },
});
