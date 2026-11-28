import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/TikZ_Studio/',
  plugins: [react()],
});
