import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, reactive } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { serializeOutboundCredentialDraft } from '@/features/outboundCredentialDraft'
import type { MASQUE } from '@/types/outbounds'
import MasqueOutbound from './MasqueOutbound.vue'

const picker = vi.hoisted(() => ({ props: {} as Record<string, unknown>, select: (_value: string | null) => {} }))
const state = vi.hoisted(() => ({
  outbounds: [{ id: 3, tag: 'tunnel' }, { id: 4, tag: 'relay' }, { id: 5, tag: 'bootstrap' }],
  endpoints: [{ tag: 'endpoint' }],
  capabilities: {
    schema: 'solovey-ui/entity-capabilities/v1', componentProfile: 'full',
    facts: [{ category: 'outbounds', type: 'masque', known: true, contextSupported: true, available: true }],
  },
}))
vi.mock('@/store/modules/data', () => ({ default: () => state }))
vi.mock('@/components/fields/SecretCredentialField.vue', () => ({ default: { render: () => null } }))
vi.mock('@/shared/ui/StrictSelect.vue', () => ({
  default: {
    props: ['modelValue', 'items', 'errorMessages'],
    emits: ['update:modelValue'],
    setup(props: Record<string, unknown>, { emit }: { emit: (event: string, value: string | null) => void }) {
      picker.props = props
      picker.select = value => emit('update:modelValue', value)
      return () => null
    },
  },
}))

const draft = (detour: string) => reactive<MASQUE>({ id: 3, type: 'masque', tag: 'tunnel', detour: 'relay', profile: { recreate: false, detour }, tls: {} })
async function renderProfile(data: ReturnType<typeof draft>) {
  const app = createSSRApp(MasqueOutbound, { data })
  const wrapper = defineComponent({ setup: (_, { slots }) => () => slots.default?.() })
  for (const name of ['card', 'card-text', 'row', 'col', 'text-field', 'switch', 'combobox', 'expansion-panels', 'expansion-panel', 'expansion-panel-text']) {
    app.component(`v-${name}`, wrapper)
  }
  app.config.globalProperties.$t = (key: string) => key
  await renderToString(app)
}

describe('MASQUE profile detour control', () => {
  it('selects an outbound or endpoint and submits it without replacing the relay detour', async () => {
    const data = draft('bootstrap')
    await renderProfile(data)
    expect(picker.props.items).toEqual(['relay', 'bootstrap', 'endpoint'])
    expect(picker.props.modelValue).toBe('bootstrap')
    picker.select('endpoint')
    expect(serializeOutboundCredentialDraft(data)).toMatchObject({ detour: 'relay', profile: { detour: 'endpoint', recreate: false } })
    picker.select(null)
    expect(serializeOutboundCredentialDraft(data)).toMatchObject({ detour: 'relay', profile: { recreate: false } })
    expect(serializeOutboundCredentialDraft(data).profile).not.toHaveProperty('detour')
  })

  it('shows the invalid saved detour without changing the record until repaired', async () => {
    const data = draft('old-detour')
    await renderProfile(data)
    expect(picker.props.modelValue).toBe('old-detour')
    expect(picker.props.errorMessages).toEqual(['nativeMasque.profileDetourInvalid'])
    expect(data.profile.detour).toBe('old-detour')
    picker.select('bootstrap')
    await renderProfile(data)
    expect(picker.props.items).not.toContain('old-detour')
    expect(picker.props.errorMessages).toEqual([])
    data.tag = 'tunnel-renamed'
    await renderProfile(data)
    expect(picker.props.items).not.toContain('tunnel')
  })
})
