import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        pdfHandler: resolve(__dirname, 'pdf-handler.html'),
        sidepanel: resolve(__dirname, 'sidepanel.html'),
      },
    },
  },
})
