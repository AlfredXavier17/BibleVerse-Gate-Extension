import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'path'

// build config for Chrome extension
export default defineConfig({
  plugins: [react()],
  build: {
    outDir: '../dashboard-dist', // put built files outside src folder
    emptyOutDir: true,
  },
  base: './', // important so extension can load assets locally
  resolve: {
    alias: {
      '@': resolve(__dirname, 'src'),
    },
  },
})
