
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({

    esbuild: {
        jsx: 'automatic'
    },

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

            external: (id) => {

                return [
                    'react',
                    'react-dom'
                ].some(
                    dependency =>
                        id === dependency ||
                        id.startsWith(dependency + '/')
                );

            }

        }

    }

});
