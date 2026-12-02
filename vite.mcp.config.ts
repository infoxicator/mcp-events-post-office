import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [viteSingleFile({ useRecommendedBuildConfig: false })],
  build: {
    outDir: 'dist/mcp',
    emptyOutDir: true,
    assetsInlineLimit: 131072,
    cssCodeSplit: false,
    rollupOptions: { input: 'mcp-app.html', output: { inlineDynamicImports: true } },
  },
});
