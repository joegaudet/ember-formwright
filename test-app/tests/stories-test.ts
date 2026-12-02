// Every story as a test: it renders, and its play function passes.
import { jigStoryTests } from '@jig-ts/test'

jigStoryTests({
  stories: import.meta.glob('../app/stories/**/*.story.gts', { eager: true }),
})
