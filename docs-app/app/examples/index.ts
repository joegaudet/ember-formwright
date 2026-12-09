import type { ComponentLike } from '@glint/template'

/** What every example module exports. */
export interface ExampleModule {
  default: ComponentLike<{ Args: { model: any } }>
  /** A fresh model for each render (and each test). */
  createModel: () => object
}

const modules = import.meta.glob<ExampleModule>('./*.gts', { eager: true })
const sources = import.meta.glob<string>('./*.gts', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const tests = import.meta.glob<string>('../../tests/examples/*-test.gts', {
  eager: true,
  query: '?raw',
  import: 'default',
})
const harnesses = import.meta.glob<string>('../../tests/harnesses/*.ts', {
  eager: true,
  query: '?raw',
  import: 'default',
})

/** The test of an example, after the harness file it imports, when it has one. */
function testSource(name: string): string | undefined {
  const test = tests[`../../tests/examples/${name}-test.gts`]
  const harness = harnesses[`../../tests/harnesses/${name}.ts`]
  if (!test || !harness) return test
  return `// tests/harnesses/${name}.ts\n${harness}\n// tests/examples/${name}-test.gts\n${test}`
}

export interface Example {
  name: string
  module: ExampleModule
  source: string
  test: string | undefined
}

export function example(name: string): Example {
  const module = modules[`./${name}.gts`]
  if (!module) throw new Error(`No example named "${name}" in docs-app/app/examples`)
  return {
    name,
    module,
    source: sources[`./${name}.gts`]!,
    test: testSource(name),
  }
}

export function exampleNames(): string[] {
  return Object.keys(modules).map(path => path.slice(2, -4))
}
