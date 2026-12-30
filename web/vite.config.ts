import { defineConfig } from 'vite'
import path from 'node:path'

export default defineConfig({
  // For GitHub Pages project sites, set base to '/<repo>/'
  base: process.env.VITE_BASE || '/',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
})
