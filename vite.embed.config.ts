import { defineConfig } from 'vite';

// Builds the drop-in script, served at /digisky.js.
export default defineConfig({
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'es2020',
    lib: {
      entry: 'src/embed.ts',
      name: 'digiskyEmbed',
      formats: ['iife'],
      fileName: () => 'digisky.js',
    },
  },
});
