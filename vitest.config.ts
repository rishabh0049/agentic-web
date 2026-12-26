import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: [
        'src/**/*.ts',
        'sites/desk/src/care-*.ts',
        'sites/desk/src/actions.ts',
        'sites/desk/src/watched.ts',
        'sites/publisher/src/publisher-data.ts',
        'sites/publisher/src/services.ts',
        'sites/publisher/src/page-store.ts',
        'sites/publisher/src/page-actions.ts',
      ],
      exclude: [
        'src/kit/cli.ts',
        'src/shared/dialog.ts',
        'src/shared/assistant-panel.ts',
        'src/kit/types.ts',
        'src/shared/runtime-types.ts',
      ],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 80 },
      reporter: ['text-summary', 'html'],
    },
  },
});
