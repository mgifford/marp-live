import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import path from 'path';

export default defineConfig({
  base: process.env.BASE_URL || '/',
  plugins: [
    svelte(),
  ],
  resolve: {
    alias: {
      $lib: path.resolve('./src/lib'),
      $components: path.resolve('./src/components'),
    },
  },
  build: {
    cssCodeSplit: false,
    chunkSizeWarningLimit: 500,
    rollupOptions: {
      input: {
        main: path.resolve('./index.html'),
        audience: path.resolve('./audience/index.html'),
        presenter: path.resolve('./presenter/index.html'),
      },
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          // Keep the heavy optional grammar/diagram/math engines lazy. The base
          // Marp Core and the always-used MathJax plugin share one renderer chunk
          // so the v5 split does not add request-count overhead on every route.
          if (id.includes('shiki') || id.includes('mermaid') || id.includes('katex') || id.includes('pele')) return;
          if (
            id.includes('@marp-team/marp-core')
            || id.includes('@marp-team/marpit')
            || id.includes('@mathjax')
            || id.includes('/markdown-it/')
          ) return 'marp-core';
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    open: true,
    https: false,
  },
  preview: {
    host: '127.0.0.1',
  },
  ssr: {
    external: ['svelte'],
  },
});
