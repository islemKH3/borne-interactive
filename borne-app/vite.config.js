import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
// host: true -> accessible depuis un téléphone du même réseau (pour le QR code)
export default defineConfig({
  plugins: [react()],
  server: { host: true, proxy: { '/api': 'http://localhost:3001' } },
});
