import { getRootElement } from '@ember/test-helpers'
import { PartHarness, testElement } from '@ember-formwright/test-support'

const page = () => getRootElement() as Element

/** One setting of the commit flow: a data layer, a mode or a scenario. */
export type FlowSetting = 'layer' | 'mode' | 'scenario'

/**
 * The commit flow diagram of the guide (`<CommitFlow />`): its settings, its steps, its lanes and
 * the small form it draws.
 */
export class CommitFlowHarness {
  /** The step that has `aria-current="step"`. */
  readonly current = new PartHarness(page, '[data-test-flow-state][aria-current="step"]')
  readonly caption = testElement('flow-caption')
  readonly status = testElement('flow-status')
  readonly backButton = testElement('flow-back')
  readonly nextButton = testElement('flow-next')

  /** The button of one setting, for example `setting('layer', 'warp-drive')`. */
  setting(kind: FlowSetting, value: string): PartHarness {
    return testElement(`flow-${kind}`, value)
  }

  /** One lane of the diagram: `field`, `draft`, `pending` or `saved`. */
  lane(name: string): PartHarness {
    return testElement('flow-lane', name)
  }

  /** The value chip of one lane. */
  laneValue(name: string): PartHarness {
    return new PartHarness(page, `[data-test-flow-lane="${name}"] [data-test-flow-value]`)
  }

  /** A part of the drawn form: `submit`, `error`, `input`, `display`, `commit` or `pressed`. */
  ui(name: string): PartHarness {
    return testElement(`flow-ui-${name}`)
  }

  async next(): Promise<void> {
    await this.nextButton.click()
  }

  async back(): Promise<void> {
    await this.backButton.click()
  }

  /** Clicks the buttons of the settings, in order: `choose(['layer', 'changeset'])`. */
  async choose(...settings: [FlowSetting, string][]): Promise<void> {
    for (const [kind, value] of settings) await this.setting(kind, value).click()
  }
}
