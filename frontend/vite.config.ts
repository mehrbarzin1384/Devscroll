import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages project site: https://mehrbarzin1384.github.io/Devscroll/
// Override with VITE_BASE=/ if the app ever moves to a root domain.
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE ?? '/Devscroll/',
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
