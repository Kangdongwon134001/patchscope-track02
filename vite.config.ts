import { defineConfig } from 'vite';
import {readFileSync} from 'node:fs';

const version=JSON.parse(readFileSync(new URL('./package.json',import.meta.url),'utf8')).version as string;
const build=process.env.GITHUB_SHA||version;

export default defineConfig({
  base: './',
  define: {__PATCHSCOPE_BUILD__: JSON.stringify(build)},
  plugins: [{name:'patchscope-build-info',
    transformIndexHtml() {return [{tag:'meta',attrs:{name:'patchscope-version',content:version},injectTo:'head'}];},
    generateBundle() {this.emitFile({type:'asset',fileName:'build-info.json',source:JSON.stringify({version,build})});}
  }],
  optimizeDeps: {
    include: ['@babel/parser', 'dexie', 'diff', 'fflate', 'pixelmatch', 'zod'],
  },
  server: {
    watch: { ignored: ['**/evidence/**'] },
  },
  build: { target: 'es2022', sourcemap: true },
  worker: { format: 'es' },
});
