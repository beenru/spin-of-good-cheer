import { defineConfig } from 'vite';
// Preserve the original project PostCSS/Tailwind configuration and locally bundled fonts.
export default defineConfig({esbuild:{jsx:'automatic'},build:{outDir:'dist',emptyOutDir:true,assetsInlineLimit:0}});
