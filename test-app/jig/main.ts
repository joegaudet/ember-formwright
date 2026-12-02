import compatModules from '@embroider/virtual/compat-modules'
import { startJig } from '@jig-ts/ember'
import App from 'test-app/app'
import config from 'test-app/config/environment'
// Only the stories page gets the look of Joinery. The app and its tests keep Formwright's theme.
import './joinery-tokens.css'
import './joinery-formwright.css'

void startJig({
  App,
  config,
  modules: compatModules,
  title: 'Formwright',
  stories: import.meta.glob('../app/stories/**/*.story.gts', { eager: true }),
  docs: import.meta.glob('../app/stories/**/*.docs.md', { eager: true }),
  start: 'Formwright/Introduction',
})
