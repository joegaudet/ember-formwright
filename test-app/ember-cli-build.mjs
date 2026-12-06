import EmberApp from 'ember-cli/lib/broccoli/ember-app.js'
import { compatBuild } from '@embroider/compat'

export default async function (defaults) {
  const { buildOnce } = await import('@embroider/vite')
  const { setConfig } = await import('@warp-drive/core/build-config')
  const app = new EmberApp(defaults, {})
  // WarpDrive reads its build flags from the macros config. The tests of
  // @ember-formwright/warp-drive save with record.save(), a legacy request method.
  setConfig(app, import.meta.dirname, { deprecations: { ENABLE_LEGACY_REQUEST_METHODS: true } })
  return compatBuild(app, buildOnce)
}
