import { defineConfig } from 'vite'
import { extensions, classicEmberSupport, ember } from '@embroider/vite'
import { babel } from '@rollup/plugin-babel'
import { jig } from '@jig-ts/vite'

export default defineConfig({
  // The demo build is served from joegaudet.com/ember-formwright/demo/.
  base: process.env.FW_DEMO ? '/ember-formwright/demo/' : '/',
  // jig(): the stories page. `pnpm start` serves it at /jig/, `pnpm build:jig` builds it to dist-jig.
  plugins: [jig(), classicEmberSupport(), ember(), babel({ babelHelpers: 'runtime', extensions })],
})
