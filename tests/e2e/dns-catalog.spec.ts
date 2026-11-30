import { expect, test, type Locator, type Page } from '@playwright/test'
import { csrfToken, enableComponent, login, mutationHeaders } from './helpers'

const manualAdd = 'Add Dns Server'

type Server = Record<string, unknown> & { tag: string; type: string }
type Config = Record<string, unknown> & {
  dns?: { servers?: Server[]; final?: string; rules?: unknown[] }
  route?: { default_domain_resolver?: unknown }
}

async function storedConfig(page: Page): Promise<Config> {
  const response = await page.request.get('api/load', { headers: { 'X-Requested-With': 'XMLHttpRequest' } })
  const result = await response.json()
  expect(result.success, result.msg).toBe(true)
  return result.obj.config
}

async function saveConfig(page: Page, config: Config) {
  const response = await page.request.post('api/save', {
    headers: mutationHeaders(await csrfToken(page)),
    form: { object: 'config', action: 'set', data: JSON.stringify(config) },
  })
  const result = await response.json()
  expect(result.success, result.msg).toBe(true)
}

async function openProvider(page: Page, provider: string) {
  await page.getByTestId('dns-catalog-open').click()
  const dialog = page.getByRole('dialog').filter({ hasText: 'DNS provider catalog' })
  await dialog.getByRole('textbox', { name: 'Search by provider, address or protocol' }).fill(provider)
  const card = dialog.getByTestId(`dns-catalog-provider-${provider}`)
  await card.locator('summary').click()
  return { dialog, card }
}

function dnsEditor(page: Page) {
  // Nexus keeps the drawer element mounted after its form closes.
  return page.getByRole('dialog').filter({
    hasText: 'Add DNS Server',
    has: page.getByRole('combobox', { name: 'Type', exact: true }),
  })
}

async function selectOption(page: Page, editor: Locator, label: string, option: string) {
  await editor.getByRole('combobox', { name: label, exact: true }).press('Enter')
  await page.getByRole('option', { name: option, exact: true }).click()
}

async function stage(page: Page, provider: string, selection: string, expected: { server?: string; port?: number; sni?: string; stamp?: boolean; bootstrap?: string }) {
  const { dialog, card } = await openProvider(page, provider)
  await card.getByRole('button', { name: selection, exact: true }).click()
  await expect(dialog).toBeHidden()
  const editor = dnsEditor(page)
  if (expected.server) await expect(editor.getByRole('textbox', { name: 'Address', exact: true })).toHaveValue(expected.server)
  if (expected.port) await expect(editor.getByRole('spinbutton', { name: 'Port', exact: true })).toHaveValue(String(expected.port))
  if (expected.sni) await expect(editor.getByRole('textbox', { name: 'SNI', exact: true })).toHaveValue(expected.sni)
  if (expected.stamp) await expect(editor.getByRole('textbox', { name: 'DNSCrypt stamp', exact: true })).toHaveValue(/^sdns:\/\//)
  const save = editor.getByRole('button', { name: 'Save', exact: true })
  if (expected.bootstrap) {
    await expect(editor.getByText('Choose a Domain Resolver', { exact: false })).toBeVisible()
    await expect(save).toBeDisabled()
    await selectOption(page, editor, 'Domain Resolver', 'Recommended')
    await expect(save).toBeDisabled()
    await selectOption(page, editor, 'Server', expected.bootstrap)
    await expect(save).toBeEnabled()
  }
  await save.click()
  await expect(editor).toBeHidden()
}

for (const mode of ['classic', 'nexus']) {
  test(`${mode} adds catalog selections through the existing DNS save command`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'import-xui')
    const original = await storedConfig(page)
    const seed: Config = {
      ...original,
      dns: {
        ...original.dns,
        final: 'catalog-fixture-bootstrap',
        rules: [],
        servers: [
          { tag: 'catalog-fixture-bootstrap', type: 'udp', server: '127.0.0.1', server_port: 1053 },
          {
            tag: 'existing-doh', type: 'https', server: '1.0.0.1', server_port: 443, path: '/dns-query',
            tls: { enabled: true, server_name: 'local-policy.example' },
          },
        ],
      },
      route: { ...original.route, default_domain_resolver: 'catalog-fixture-bootstrap' },
    }
    try {
      await saveConfig(page, seed)
      await page.goto('dns')
      const before = await storedConfig(page)
      const expected: Array<Partial<Server>> = []
      const bootstrap = seed.dns!.final!
      if (mode === 'classic') {
        await stage(page, 'Cloudflare', 'Review UDP 1.0.0.1:53', { server: '1.0.0.1', port: 53 })
        await stage(page, 'Cloudflare', 'Review TCP [2606:4700:4700::1001]:53', { server: '2606:4700:4700::1001', port: 53 })
        await stage(page, 'Cloudflare', 'Review DoT cloudflare-dns.com:853', { server: 'cloudflare-dns.com', port: 853, sni: 'cloudflare-dns.com', bootstrap })
        expected.push(
          { type: 'udp', server: '1.0.0.1', server_port: 53 },
          { type: 'tcp', server: '2606:4700:4700::1001', server_port: 53 },
          { type: 'tls', server: 'cloudflare-dns.com', tls: { server_name: 'cloudflare-dns.com' }, domain_resolver: bootstrap },
        )
      } else {
        await stage(page, 'Control D Без рекламы', 'Review DoH https://freedns.controld.com/p2', { server: 'freedns.controld.com', port: 443, sni: 'freedns.controld.com', bootstrap })
        const { dialog, card } = await openProvider(page, 'Cloudflare')
        await expect(card.getByText('The same endpoint has different settings in existing-doh.')).toBeVisible()
        await dialog.getByRole('button', { name: 'Close', exact: true }).click()
        await stage(page, 'Cloudflare', 'Review DoH 1.0.0.1:443', { server: '1.0.0.1', port: 443, sni: 'cloudflare-dns.com' })
        expected.push(
          { type: 'https', server: 'freedns.controld.com', path: '/p2', tls: { server_name: 'freedns.controld.com' }, domain_resolver: bootstrap },
          { type: 'https', server: '1.0.0.1', path: '/dns-query', tls: { server_name: 'cloudflare-dns.com' } },
        )
      }
      expect((await storedConfig(page)).dns).toEqual(before.dns)
      const saved = page.waitForResponse(response => response.request().method() === 'POST' && response.url().endsWith('/api/save'))
      const pageSave = page.getByRole('button', { name: 'Save', exact: true })
        .and(page.locator('button:not([role="dialog"] *)'))
      await pageSave.click()
      const response = await saved
      const result = await response.json()
      expect(result.success, result.msg).toBe(true)
      const after = await storedConfig(page)
      expect(after.dns?.servers?.slice(0, before.dns?.servers?.length)).toEqual(before.dns?.servers)
      expect(after.dns?.servers?.slice(before.dns?.servers?.length)).toMatchObject(expected)
      expect(after.dns?.final).toBe(before.dns?.final)
      expect(after.dns?.rules).toEqual(before.dns?.rules)
      expect(after.route?.default_domain_resolver).toEqual(before.route?.default_domain_resolver)

      const { dialog, card } = await openProvider(page, 'Cloudflare')
      await expect(card.getByText(/Already configured as/)).toHaveCount(mode === 'classic' ? 2 : 1)
      if (mode === 'classic') {
        await expect(card.getByText('The same endpoint has different settings in dns-tls.')).toBeVisible()
      }
      await dialog.getByRole('button', { name: 'Close', exact: true }).click()
      const refused = await page.request.post('api/save', {
        headers: mutationHeaders(),
        form: { object: 'config', action: 'set', data: JSON.stringify(seed) },
      })
      expect(refused.status()).toBe(403)
      expect((await storedConfig(page)).dns).toEqual(after.dns)
    } finally {
      await saveConfig(page, original)
    }
  })
}

test('the catalog responds to Core capability and Panel Import state', async ({ page }) => {
  await login(page)
  await enableComponent(page, 'import-xui')
  const capabilities = await (await page.request.get('api/capabilities')).json()
  expect(capabilities.success).toBe(true)
  const available = capabilities.obj.facts.some((fact: { category: string; type: string; available: boolean }) => fact.category === 'dns' && fact.type === 'sdns' && fact.available)
  await page.goto('dns')
  const provider = 'quad9-dnscrypt-ip4-nofilter-pri'
  const { dialog, card } = await openProvider(page, provider)
  if (available) {
    await card.getByRole('button', { name: 'Review DNSCrypt 9.9.9.10:8443', exact: true }).click()
    const editor = dnsEditor(page)
    await expect(editor.getByRole('textbox', { name: 'DNSCrypt stamp' })).toHaveValue(/^sdns:\/\//)
    await editor.getByRole('button', { name: 'Close', exact: true }).first().click()
    await expect(editor).toBeHidden()
  } else {
    await expect(card.getByRole('button', { name: 'Review DNSCrypt 9.9.9.10:8443', exact: true })).toBeDisabled()
    await expect(card.getByText(/Unavailable on the selected Core/)).toBeVisible()
    await dialog.getByRole('button', { name: 'Close', exact: true }).click()
  }
  try {
    const response = await page.request.post('api/update/components/import-xui/disable', { headers: mutationHeaders(await csrfToken(page)) })
    expect((await response.json()).success).toBe(true)
    await page.reload()
    await expect(page.getByRole('button', { name: manualAdd, exact: true })).toBeVisible()
    await expect(page.getByTestId('dns-catalog-open')).toHaveCount(0)
  } finally {
    await enableComponent(page, 'import-xui')
  }
})
