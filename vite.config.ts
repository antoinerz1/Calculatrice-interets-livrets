import { defineConfig } from 'vitest/config';

// Vite compile l'interface dans dist/ ; Wrangler compile et sert le Worker (voir wrangler.jsonc).
export default defineConfig({ build: { target: 'es2023', rolldownOptions: { input: ['index.html', 'en.html'] } } });
