import { defineFixture } from '../../component-fixtures/component-fixture'
import { ConnectionList, WebCrm, type CrmConnectionSummary, type CrmViewState } from './WebCrm'

const syntheticConnections: readonly CrmConnectionSummary[] = [
  {
    id: 'synthetic-claude',
    projectId: 'example-a',
    label: 'Example Claude connection',
    provider: 'Anthropic',
    status: 'configured',
    models: ['example-claude-model']
  },
  {
    id: 'synthetic-openai',
    projectId: 'example-b',
    label: 'Example OpenAI backup',
    provider: 'OpenAI',
    status: 'rate_limited',
    models: ['example-openai-model'],
    usage: { used: 12, limit: 20, unit: 'requests' },
    resetAt: '2027-01-01 00:00 UTC',
    errorCode: 'rate_limited'
  }
]

const syntheticView: CrmViewState = {
  kind: 'ready',
  organizationLabel: 'Example organization',
  projects: [
    { id: 'example-a', label: 'Example project A' },
    { id: 'example-b', label: 'Example project B' }
  ],
  connections: syntheticConnections,
  modelSetting: { modelId: 'example-claude-model', source: 'user', canSwitchModel: false }
}

export const unconfiguredDesktop = defineFixture({
  width: 900,
  render: () => <WebCrm onBack={() => {}} />
})

export const unconfiguredNarrow = defineFixture({
  width: 375,
  render: () => <WebCrm onBack={() => {}} />
})

export const syntheticProviders = defineFixture({
  width: 600,
  render: () => <ConnectionList connections={syntheticConnections} />
})

export const readyDesktop = defineFixture({
  width: 1000,
  render: () => <WebCrm onBack={() => {}} view={syntheticView} />
})

export const readyNarrow = defineFixture({
  width: 375,
  render: () => <WebCrm onBack={() => {}} view={syntheticView} />
})

export const signedOut = defineFixture({
  width: 600,
  render: () => <WebCrm onBack={() => {}} view={{ kind: 'signed_out' }} />
})

export const forbidden = defineFixture({
  width: 600,
  render: () => <WebCrm onBack={() => {}} view={{ kind: 'forbidden' }} />
})

export const unavailable = defineFixture({
  width: 600,
  render: () => <WebCrm onBack={() => {}} view={{ kind: 'unavailable' }} />
})

export const readyModels = defineFixture({
  width: 900,
  render: () => <WebCrm onBack={() => {}} view={syntheticView} />,
  interact: async (frame) => {
    Array.from(frame.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Models')
      ?.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
})

export const readyUsage = defineFixture({
  width: 900,
  render: () => <WebCrm onBack={() => {}} view={syntheticView} />,
  interact: async (frame) => {
    Array.from(frame.querySelectorAll('button'))
      .find((button) => button.textContent?.trim() === 'Usage')
      ?.click()
    await new Promise((resolve) => requestAnimationFrame(resolve))
  }
})
