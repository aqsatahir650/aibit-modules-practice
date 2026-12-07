
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

const externalPackages = [
    'react',
    'react-dom',
    'react-router',
    'react-router-dom',
    'axios',
    'lucide-react',
    'recharts'
];

export default defineConfig({
    plugins: [
        react(),
        tailwindcss()
    ],

    build: {
        lib: {
            entry: fileURLToPath(
                new URL('./src/index.js', import.meta.url)
            ),
            formats: ['es'],
            fileName: () => 'index.js',
            cssFileName: 'style'
        },

        rollupOptions: {
            external: (id) =>
                externalPackages.some(
                    (pkg) =>
                        id === pkg ||
                        id.startsWith(`${pkg}/`)
                )
        },

        sourcemap: false,
        cssCodeSplit: false
    }
});
