/// <reference types="vitest" />
import { configDefaults, defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.{test,spec}.{js,mjs,ts,tsx}'],
    exclude: [...configDefaults.exclude, 'scripts/**', 'src-tauri/target/**'],
    globals: true,
    environment: 'jsdom',
    setupFiles: './tests/support/setup.ts',
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
