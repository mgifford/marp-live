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
