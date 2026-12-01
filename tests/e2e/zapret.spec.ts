import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs/promises'
import { csrfToken, enableComponent, login, mutationHeaders } from './helpers'

const strategies = 'api/components/zapret/strategies'

for (const mode of ['classic', 'nexus']) {
  test(`${mode} preserves ordered Circular variants through the native editor`, async ({ page }) => {
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    await page.goto('zapret')
    await page.getByRole('button', { name: 'New strategy', exact: true }).click()
    const dialog = page.getByTestId('zapret-strategy-editor')
    const name = `${mode} Circular round trip`
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
    await dialog.getByRole('button', { name: 'HTTP/TCP preset', exact: true }).click()
    await dialog.getByRole('combobox', { name: 'TCP action', exact: true }).press('Enter')
    await page.getByRole('option', { name: 'Circular', exact: true }).click()
    const failures = dialog.getByRole('spinbutton', { name: 'Failures before rotation', exact: true })
    const splits = dialog.getByRole('textbox', { name: 'Split bytes (ordered)', exact: true })
    await failures.fill('2')
    await splits.fill('17,9')
    const rawButton = dialog.getByRole('button', { name: 'Native options', exact: true })
    const native = dialog.getByRole('textbox', { name: 'Native options', exact: true })
    await rawButton.click()
    await expect(native).toHaveValue(/--in-range=-n32[\s\S]*circular:fails=2[\s\S]*--in-range=x[\s\S]*multisplit:pos=17:strategy=1[\s\S]*multisplit:pos=9:strategy=2/)
    const updated = (await native.inputValue()).replace('circular:fails=2', 'circular:fails=3')
      .replace('multisplit:pos=17:strategy=1', 'multisplit:pos=23:strategy=1')
    await native.fill(updated)
    await dialog.getByRole('button', { name: 'Profiles', exact: true }).click()
    await expect(failures).toHaveValue('3')
    await expect(splits).toHaveValue('23,9')
    await rawButton.click()
    await expect(native).toHaveValue(updated)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()

    const row = page.getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) })
    await expect(row).toBeVisible()
    const file = page.waitForEvent('download')
    await row.getByRole('button', { name: 'Export', exact: true }).click()
    const transfer = JSON.parse(await fs.readFile(await (await file).path(), 'utf8'))
    expect(transfer.strategy.raw).toBe(updated)
    expect(transfer.strategy.definition.needsReturn).toBe(true)
    expect(transfer.strategy.definition.profiles[0].circular).toEqual({ failures: 3, splits: [23, 9] })
    await row.getByRole('button', { name: 'Delete strategy', exact: true }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete strategy', exact: true }).click()
    await expect(row).toHaveCount(0)
  })
}

for (const mode of ['classic', 'nexus']) {
  const http = 'qualified-http-proxy'
  const hy1 = 'qualified-hysteria-v1'
  const hy2 = 'qualified-hysteria2'
  const hop1 = 'port-hopping-hysteria-v1'
  const hop2 = 'port-hopping-hysteria2'
  const selector = 'qualified-proxy-group'
  const vless = 'qualified-vless-tcp'
  const tuic = 'qualified-tuic-udp'
  const socks = 'negotiated-socks5-relay'
  const mieru = 'qualified-mieru-ranges'
  const sudoku = 'qualified-sudoku-tcp'
  const tor = 'native-tor-relays'
  const strategy = 'outer-strategy'
  const bindingRevision = 'a'.repeat(64)
  const credential = { intent: 'replace', value: 'editor-fixture' }

  const setupOuterSocketEditor = async (page: Page, initiallyEnabled = false) => {
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    let enabled = initiallyEnabled
    let ready = true
    let zapretPresent = true
    let httpMark = '0x000'
    await page.route(/\/api\/load(?:\?|$)/, async route => {
      const response = await route.fetch()
      const body = await response.json()
      if (!zapretPresent && Array.isArray(body.obj?.components)) {
        body.obj.components = body.obj.components.filter((component: { id: string }) => component.id !== 'zapret')
      }
      // Supply capabilities missing from the browser fixture's Core build.
      // Installed provider tests cover the sockets separately.
      for (const fact of body.obj?.capabilities?.facts ?? []) {
        if (fact.category === 'outbounds' && ['hysteria', 'hysteria2', 'tuic', 'mieru', 'sudoku', 'tor'].includes(fact.type)) {
          Object.assign(fact, { registered: true, compiled: true, available: true })
        }
      }
      if (Array.isArray(body.obj?.outbounds)) body.obj.outbounds.push(
        ...Array.from({ length: mode === 'nexus' ? 11 : 0 }, (_, index) => ({
          id: 97_900 + index, tag: 'fixture-page-' + index, type: 'direct',
        })),
        { id: 98_001, tag: http, type: 'http', server: '203.0.113.2', server_port: 19080,
          routing_mark: httpMark, zapretBindingRevision: bindingRevision, zapret: { outboundRef: http, strategyRef: strategy, enabled } },
        { id: 98_002, tag: hy2, type: 'hysteria2', server: '2001:db8:2::2', server_port: 19452, tls: { enabled: true } },
        { id: 98_003, tag: hop2, type: 'hysteria2', server: '2001:db8:2::2', server_ports: '19452:19455', hop_interval: '1s', tls: { enabled: true } },
        { id: 98_004, tag: selector, type: 'selector', outbounds: [http, hy2, vless, tuic], default: http },
        { id: 98_005, tag: vless, type: 'vless', server: '203.0.113.2', server_port: 19081, network: 'udp' },
        { id: 98_006, tag: tuic, type: 'tuic', server: '203.0.113.2', server_port: 19452, network: 'tcp', tls: { enabled: true } },
        { id: 98_007, tag: socks, type: 'socks', server: '203.0.113.2', server_port: 1080, network: 'tcp', version: '5' },
        { id: 98_008, tag: hy1, type: 'hysteria', server: '203.0.113.2', server_port: 19452,
          up_mbps: 20, down_mbps: 30, auth_str: 'fixture-auth', obfs: 'fixture-xplus', tls: { enabled: true } },
        { id: 98_009, tag: hop1, type: 'hysteria', server: '203.0.113.2', server_ports: '19452:19455', hop_interval: '1s',
          up_mbps: 20, down_mbps: 30, auth_str: 'fixture-auth', obfs: 'fixture-xplus', tls: { enabled: true } },
        { id: 98_010, tag: mieru, type: 'mieru', server: '203.0.113.2', server_ports: ['19460-19462'],
          transport: 'UDP', username: 'fixture-user', password: credential },
        { id: 98_011, tag: sudoku, type: 'sudoku', server: '203.0.113.2', server_port: 19463,
          http_mask: { enabled: true, mode: 'ws' }, key: credential },
        { id: 98_012, tag: tor, type: 'tor' },
      )
      await route.fulfill({ response, json: body })
    })
    await page.route(`**/${strategies}`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      ready, catalog: { records: { [strategy]: { name: 'Outer strategy' } } }, references: [],
    } } }))
    const saves: unknown[] = []
    await page.route('**/api/save', async route => {
      const form = new URLSearchParams(route.request().postData() ?? '')
      expect(form.get('object')).toBe('outbounds')
      expect(form.get('action')).toBe('edit')
      const saved = JSON.parse(form.get('data') ?? '{}')
      saves.push(saved)
      if (saved.tag === http) {
        expect(saved.zapretBindingRevision).toBe(bindingRevision)
        enabled = saved.zapret.enabled
        httpMark = saved.routing_mark
      }
      await route.fulfill({ json: { success: true, msg: '', obj: {} } })
    })
    const editor = page.getByRole('dialog')
    const toggle = editor.getByLabel('Zapret', { exact: true })
    const edit = async (tag: string) => {
      await page.goto('outbounds')
      if (mode === 'nexus') await page.getByRole('textbox', { name: 'Search', exact: true }).fill(tag)
      const row = (mode === 'classic' ? page.locator('.outbounds__card') : page.getByRole('row'))
        .filter({ has: page.getByText(tag, { exact: true }) })
      await row.getByRole('button', { name: 'Edit', exact: true }).click()
      await expect(editor.getByRole('textbox', { name: 'Tag', exact: true })).toHaveValue(tag)
    }
    const setReady = (value: boolean) => {
      ready = value
    }
    const hideZapretComponent = () => { zapretPresent = false }
    return { editor, toggle, edit, saves, setReady, hideZapretComponent }
  }

  test(`${mode} explains unqualified Tor egress and can turn off an existing binding`, async ({ page }) => {
    const { editor, toggle, edit, saves, hideZapretComponent } = await setupOuterSocketEditor(page, true)
    const torReason = editor.getByText(/Tor chooses remote relays at runtime/)
    await edit(tor)
    await expect(torReason).toBeVisible()
    await expect(toggle).toHaveCount(0)
    await expect(editor.getByRole('button', { name: 'Save', exact: true })).toBeEnabled()

    hideZapretComponent()
    await edit(tor)
    await expect(torReason).toHaveCount(0)
    await expect(toggle).toHaveCount(0)

    await edit(http)
    await expect(toggle).toBeChecked()
    await expect(editor.getByText(/An existing binding can still be turned off/)).toBeVisible()
    await toggle.uncheck()
    await expect(toggle).toBeDisabled()
    await editor.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => saves.at(-1)).toMatchObject({ tag: http, zapret: { outboundRef: http, strategyRef: strategy, enabled: false } })
  })

  test(`${mode} distinguishes the MASQUE L4 relay binding from profile registration`, async ({ page }) => {
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    const tag = 'masque-split-egress'
    const relay = { outboundRef: 'masque-relay-direct', strategyRef: 'relay-udp', enabled: true }
    const profile = { outboundRef: 'masque-profile-direct', strategyRef: 'profile-tcp', enabled: true }
    // Only the configured references are projected here; the native socket is tested separately.
    await page.route(/\/api\/load(?:\?|$)/, async route => {
      const response = await route.fetch()
      const data = await response.json()
      const facts = data.obj?.capabilities?.facts
      if (Array.isArray(facts)) {
        data.obj.capabilities.facts = facts.filter(fact => fact.category !== 'outbounds' || fact.type !== 'masque')
        data.obj.capabilities.facts.push({ category: 'outbounds', type: 'masque', runtimeType: 'masque', known: true,
          contextSupported: true, registered: true, compiled: true, available: true })
      }
      // Incremental loads can omit unchanged sections.
      if (Array.isArray(data.obj?.outbounds)) data.obj.outbounds.push(
        { id: 98_020, type: 'masque', tag, use_l4_proxy: true, detour: relay.outboundRef, profile: { detour: profile.outboundRef } },
        { id: 98_021, type: 'direct', tag: relay.outboundRef, zapret: relay },
        { id: 98_022, type: 'direct', tag: profile.outboundRef, zapret: profile },
      )
      await route.fulfill({ response, json: data })
    })
    await page.route(`**/${strategies}`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      ready: true,
      catalog: { records: { [relay.strategyRef]: { name: 'Relay strategy' }, [profile.strategyRef]: { name: 'Profile strategy' } } },
      references: [{ ...relay, state: 'applied' }, { ...profile, state: 'applied' }],
    } } }))
    await login(page)
    await enableComponent(page, 'zapret')
    await page.goto('outbounds')
    if (mode === 'nexus') await page.getByRole('textbox', { name: 'Search', exact: true }).fill(tag)
    const row = (mode === 'classic' ? page.locator('.outbounds__card') : page.getByRole('row'))
      .filter({ has: page.getByText(tag, { exact: true }) })
    await row.getByRole('button', { name: 'Edit', exact: true }).click()
    const editor = page.getByRole('dialog')
    const relayBinding = editor.getByText(`Zapret via ${relay.outboundRef} · Relay strategy`, { exact: true })
    await expect(relayBinding).toBeVisible()
    await expect(editor.getByText('MASQUE relay (QUIC/UDP) only. Profile registration has a separate route.')).toBeVisible()
    await expect(editor.getByText('Outbound binding applied; packet matches are not shown here.')).toBeVisible()
    await expect(editor.getByText(/Zapret via .*masque-profile-direct/)).toHaveCount(0)
    await expect(editor.getByLabel('Zapret', { exact: true })).toHaveCount(0)

    await editor.getByLabel('L4 proxy mode', { exact: true }).uncheck()
    await expect(relayBinding).toHaveCount(0)
    await expect(editor.getByText('No direct Zapret binding for this MASQUE path.')).toBeVisible()
  })

  test(`${mode} binds a fixed HTTP proxy while preserving SOCKS relay and Selector restrictions`, async ({ page }) => {
    const { editor, toggle, edit, saves, setReady } = await setupOuterSocketEditor(page)
    await edit(http)
    await expect(toggle).toBeEnabled()
    await expect(editor.getByText(/Outer TCP connection to the HTTP proxy only/)).toBeVisible()
    const routingMark = editor.getByRole('textbox', { name: 'Linux Routing Mark', exact: true })
    await routingMark.fill('0X_40000001')
    await expect(toggle).toBeDisabled()
    await expect(editor.getByText(/only the bits in 0xc0000000/)).toBeVisible()
    await routingMark.fill('020000000000')
    await expect(routingMark).toHaveValue('020000000000')
    await expect(editor.getByText(/Host must delegate the exact nonzero value/)).toBeVisible()
    await expect(toggle).toBeEnabled()
    await toggle.check()
    await editor.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => saves.at(-1)).toMatchObject({ tag: http, server_port: 19080, routing_mark: '020000000000', zapret: { outboundRef: http, strategyRef: strategy, enabled: true } })

    setReady(false)
    await edit(http)
    await expect(toggle).toBeChecked()
    await expect(editor.getByText(/An existing binding can still be turned off/)).toBeVisible()
    await toggle.uncheck()
    await editor.getByRole('button', { name: 'Save', exact: true }).click()
    await expect.poll(() => saves.at(-1)).toMatchObject({ tag: http, server_port: 19080, routing_mark: '020000000000', zapret: { outboundRef: http, strategyRef: strategy, enabled: false } })

    setReady(true)
    await edit(socks)
    await expect(toggle).toBeDisabled()
    await expect(editor.getByText(/SOCKS5 can negotiate a separate UDP relay/)).toBeVisible()
    await edit(selector)
    await expect(toggle).toHaveCount(0)
    await expect(editor.getByText(/depends on the live group selection/)).toBeVisible()
  })

  test(`${mode} binds fixed and hopping Hysteria, VLESS and TUIC outer sockets`, async ({ page }) => {
    const { editor, toggle, edit, saves } = await setupOuterSocketEditor(page)
    for (const tag of [hy1, hy2]) {
      await edit(tag)
      await expect(toggle).toBeEnabled()
      await expect(editor.getByText(/applies to the outer UDP connection to the Hysteria server/)).toBeVisible()
      await toggle.check()
      await editor.getByRole('combobox', { name: 'Zapret strategy', exact: true }).press('Enter')
      await page.getByRole('option', { name: 'Outer strategy', exact: true }).click()
      await editor.getByRole('button', { name: 'Save', exact: true }).click()
      await expect.poll(() => saves.at(-1)).toMatchObject({ tag, server_port: 19452, zapret: { outboundRef: tag, strategyRef: strategy, enabled: true } })
      if (tag === hy1) expect(saves.at(-1)).toMatchObject({ obfs: 'fixture-xplus', auth_str: 'fixture-auth' })
    }
    for (const tag of [hop1, hop2]) {
      await edit(tag)
      await expect(editor.getByRole('textbox', { name: /^Port Ranges/ })).toHaveValue('19452:19455')
      await expect(toggle).toBeEnabled()
      await expect(editor.getByText(/must cover every hopping port in each selected IP family/)).toBeVisible()
      await toggle.check()
      await editor.getByRole('combobox', { name: 'Zapret strategy', exact: true }).press('Enter')
      await page.getByRole('option', { name: 'Outer strategy', exact: true }).click()
      await editor.getByRole('button', { name: 'Save', exact: true }).click()
      await expect.poll(() => saves.at(-1)).toMatchObject({ tag, server_ports: '19452:19455', hop_interval: '1s', zapret: { outboundRef: tag, strategyRef: strategy, enabled: true } })
      expect(saves.at(-1)).not.toHaveProperty('server_port')
    }
    for (const [tag, port, scope] of [[vless, 19081, 'Outer TCP only'], [tuic, 19452, 'Outer QUIC/UDP only']] as const) {
      await edit(tag)
      await expect(toggle).toBeEnabled()
      await expect(editor.getByText(new RegExp(`^${scope}`))).toBeVisible()
      await toggle.check()
      await editor.getByRole('combobox', { name: 'Zapret strategy', exact: true }).press('Enter')
      await page.getByRole('option', { name: 'Outer strategy', exact: true }).click()
      await editor.getByRole('button', { name: 'Save', exact: true }).click()
      await expect.poll(() => saves.at(-1)).toMatchObject({ tag, server_port: port, zapret: { outboundRef: tag, strategyRef: strategy, enabled: true } })
      if (tag === vless) expect(saves.at(-1)).not.toHaveProperty('transport')
    }
  })

  test(`${mode} binds Mieru and Sudoku outer sockets and preserves their native settings`, async ({ page }) => {
    const { editor, toggle, edit, saves } = await setupOuterSocketEditor(page)
    for (const [tag, scope, native] of [
      [mieru, /^Outer UDP\. The strategy must cover/, { transport: 'UDP', server_ports: ['19460-19462'], password: credential }],
      [sudoku, /^Outer TCP only/, { server_port: 19463, http_mask: { enabled: true, mode: 'ws' }, key: credential }],
    ] as const) {
      await edit(tag)
      await expect(toggle).toBeEnabled()
      await expect(editor.getByText(scope)).toBeVisible()
      await toggle.check()
      await editor.getByRole('combobox', { name: 'Zapret strategy', exact: true }).press('Enter')
      await page.getByRole('option', { name: 'Outer strategy', exact: true }).click()
      await editor.getByRole('button', { name: 'Save', exact: true }).click()
      await expect.poll(() => saves.at(-1)).toMatchObject({ tag, ...native, zapret: { outboundRef: tag, strategyRef: strategy, enabled: true } })
      if (tag === mieru) expect(saves.at(-1)).not.toHaveProperty('server_port')
    }
  })

  test(`${mode} preserves Direct source binds and explains DNS detour coverage`, async ({ page }) => {
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    const direct = 'qualified-source-direct'
    const strategy = 'resolver-strategy'
    let enabled = false
    // This browser fixture only supplies the installed status projection.
    // Source ownership and DNS retries are exercised in the installed guest.
    await page.route(/\/api\/load(?:\?|$)/, async route => {
      const response = await route.fetch()
      const body = await response.json()
      if (Array.isArray(body.obj?.outbounds)) body.obj.outbounds.push({
        id: 99_001, tag: direct, type: 'direct', bind_interface: 'eth0',
        inet4_bind_address: '198.18.0.5', inet6_bind_address: '2001:db8:1::5', routing_mark: '0x000', netns: '',
        zapret: { outboundRef: direct, strategyRef: strategy, enabled },
      })
      // The shared browser fixture can use Official. Model an available
      // Extended DNSCrypt capability without running a resolver in the browser.
      const facts = body.obj?.capabilities?.facts
      if (Array.isArray(facts)) {
        body.obj.capabilities.facts = facts.filter(fact => fact.category !== 'dns' || fact.type !== 'sdns')
        body.obj.capabilities.facts.push({ category: 'dns', type: 'sdns', runtimeType: 'sdns', known: true,
          contextSupported: true, registered: true, compiled: true, available: true })
      }
      await route.fulfill({ response, json: body })
    })
    await page.route(`**/${strategies}`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      catalog: { records: { [strategy]: { name: 'Resolver strategy' } } }, ready: true,
      references: [{ outboundRef: direct, strategyRef: strategy, enabled, state: enabled ? 'applied' : 'off' }],
    } } }))

    await page.goto('outbounds')
    const row = (mode === 'classic' ? page.locator('.outbounds__card') : page.getByRole('row'))
      .filter({ has: page.getByText(direct, { exact: true }) })
    await row.getByRole('button', { name: 'Edit', exact: true }).click()
    const editor = page.getByRole('dialog')
    const toggle = editor.getByLabel('Zapret', { exact: true })
    await expect(toggle).toBeEnabled()
    await toggle.check()
    await expect(editor.getByRole('textbox', { name: 'Bind to Network Interface', exact: true })).toHaveValue('eth0')
    await expect(editor.getByRole('textbox', { name: 'Bind to IPv4', exact: true })).toHaveValue('198.18.0.5')
    await expect(editor.getByRole('textbox', { name: 'Bind to IPv6', exact: true })).toHaveValue('2001:db8:1::5')

    enabled = true
    await page.goto('dns')
    await page.getByRole('button', { name: 'Add Dns Server', exact: true }).first().click()
    const dns = page.getByRole('dialog').filter({ hasText: 'Add DNS Server' })
    const type = dns.getByRole('combobox', { name: 'Type', exact: true })
    const transport = dns.getByRole('combobox', { name: 'Transport via', exact: true })
    for (const [protocol, coverage] of [
      ['tcp', /must cover TCP for the resolver port/],
      ['udp', /Truncated replies are retried over TCP/],
      ['sdns', /UDP for the resolver port and IP family in the DNSCrypt stamp.*does not retry over TCP/],
    ] as const) {
      await type.press('Enter')
      await page.getByRole('option', { name: protocol, exact: true }).click()
      await expect(transport).toHaveCount(1)
      await expect(dns.getByText(/Zapret via/)).toHaveCount(0)
      await transport.press('Enter')
      await page.getByRole('option', { name: direct, exact: true }).click()
      await expect(dns.getByText(/Outbound binding applied; packet matches are not shown here/)).toBeVisible()
      await expect(dns.getByText(coverage)).toBeVisible()
      await expect(dns.getByRole('combobox', { name: 'Zapret strategy', exact: true })).toHaveCount(0)
      await transport.press('Enter')
      await page.getByRole('option', { name: 'Default transport', exact: true }).click()
    }
  })

  test(`${mode} reports a fixed proxy's outer binding in DNS without applying it`, async ({ page }) => {
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    const tag = 'dns-fixed-proxy'
    const group = 'dns-static-selector'
    const binding = { outboundRef: tag, strategyRef: 'proxy-strategy', enabled: true }
    await page.route(/\/api\/load(?:\?|$)/, async route => {
      const response = await route.fetch()
      const body = await response.json()
      if (Array.isArray(body.obj?.outbounds)) body.obj.outbounds.push(
        { id: 99_011, tag, type: 'http', server: 'proxy.example.test', server_port: 8443, zapret: binding },
        { id: 99_012, tag: group, type: 'selector', outbounds: [tag] },
        { id: 99_013, tag: 'dns-pending-group', type: 'selector', outbounds: [tag, group], default: tag },
      )
      await route.fulfill({ response, json: body })
    })
    await page.route(`**/${strategies}`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      catalog: { records: { [binding.strategyRef]: { name: 'Proxy strategy' } } }, ready: true,
      references: [{ ...binding, state: 'applied' }],
    } } }))
    await page.goto('dns')
    await page.getByRole('button', { name: 'Add Dns Server', exact: true }).first().click()
    const dns = page.getByRole('dialog').filter({ hasText: 'Add DNS Server' })
    await dns.getByRole('combobox', { name: 'Type', exact: true }).press('Enter')
    await page.getByRole('option', { name: 'https', exact: true }).click()
    const transport = dns.getByRole('combobox', { name: 'Transport via', exact: true })
    for (const selected of [tag, group]) {
      await transport.press('Enter')
      await page.getByRole('option', { name: selected, exact: true }).click()
      await expect(dns.getByText(`Zapret via ${tag} · Proxy strategy`, { exact: true })).toBeVisible()
      await expect(dns.getByText(/outer socket only/)).toBeVisible()
      await expect(dns.getByText(/must cover TCP for the resolver port/)).toHaveCount(0)
      await expect(dns.getByRole('combobox', { name: 'Zapret strategy', exact: true })).toHaveCount(0)
    }
    await transport.press('Enter')
    await page.getByRole('option', { name: 'dns-pending-group', exact: true }).click()
    await expect(dns.getByText(/depends on the live group selection/)).toBeVisible()
    await expect(dns.getByText(/Zapret via/)).toHaveCount(0)
  })

  test(`${mode} shows native profile evidence for the applied Direct only`, async ({ page }) => {
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    let applied = true
    let attempted: object | undefined
    // The installed broker proof qualifies the evidence source. Here exercise
    // the presentation, including an out-of-date observation in a response.
    await page.route(`**/${strategies}`, route => route.fulfill({ json: { success: true, obj: {
      catalog: { records: {} }, ready: true, revision: 'example-revision', references: [
        { outboundRef: 'trace-a', strategyRef: 'http-a', enabled: true, queue: 401,
          state: applied ? 'applied' : 'pending', nativeMatches: { profiles: ['http-profile-a'] } },
        { outboundRef: 'trace-b', strategyRef: 'http-b', enabled: true, queue: 401, state: 'applied', nativeMatches: {} },
      ],
    } } }))
    await page.route('**/api/components/zapret/diagnose', async route => {
      attempted = route.request().postDataJSON()
      await route.fulfill({ json: { success: true, obj: { OK: false, Error: 'outbound_check_timeout' } } })
    })
    await page.goto('zapret')
    await page.getByRole('tab', { name: 'Runtime', exact: true }).click()
    const row = (ref: string) => page.getByRole('row').filter({ has: page.getByText(ref, { exact: true }) })
    await expect(row('trace-a').getByText('http-profile-a', { exact: true })).toBeVisible()
    await expect(row('trace-b').getByText('No native profile observed yet', { exact: true })).toBeVisible()
    await row('trace-a').getByRole('button', { name: 'Run the HTTPS egress check' }).click()
    await expect(page.getByText('HTTPS through trace-a: Probe timed out', { exact: true })).toBeVisible()
    expect(attempted).toEqual({ outboundRef: 'trace-a', strategyRef: 'http-a', expectedRevision: 'example-revision' })
    applied = false
    await page.getByRole('button', { name: 'Refresh', exact: true }).click()
    await expect(row('trace-a').getByText('Desired differs from applied')).toBeVisible()
    await expect(row('trace-a').getByRole('button', { name: 'Run the HTTPS egress check' })).toBeDisabled()
    await expect(page.getByText('http-profile-a', { exact: true })).toHaveCount(0)
  })

  test(`${mode} attaches a shared QUIC blob and exports its reference`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    await page.goto('zapret')
    const blobID = `${mode}-quic-decoy`
    const name = `${mode} QUIC strategy`
    const row = (title: string) => page.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) })
    const dialog = page.getByRole('dialog')
    const strategyEditor = page.getByTestId('zapret-strategy-editor')
    const assets = page.getByRole('tab', { name: 'Lists & assets', exact: true })
    const blob = '405549' + 'a5'.repeat(1298)
    const blobSource = dialog.getByRole('textbox', { name: 'Hexadecimal bytes (up to 16 KiB)', exact: true })
    await assets.click()
    await page.getByRole('button', { name: 'New QUIC blob', exact: true }).click()
    await dialog.getByRole('textbox', { name: 'Blob ID', exact: true }).fill(blobID)
    await blobSource.fill(blob)
    await expect(dialog.getByText('The selected path MTU can limit datagram delivery.')).toBeVisible()
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row(blobID)).toContainText('1301 bytes')

    await page.reload()
    await assets.click()
    await row(blobID).getByRole('button', { name: 'Edit QUIC blob', exact: true }).click()
    await expect(blobSource).toHaveValue(blob)
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()

    await page.getByRole('button', { name: 'New strategy', exact: true }).click()
    await strategyEditor.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
    await strategyEditor.getByRole('button', { name: 'QUIC/UDP preset', exact: true }).click()
    await strategyEditor.getByRole('combobox', { name: 'QUIC decoy blob', exact: true }).press('Enter')
    await page.getByRole('option', { name: blobID, exact: true }).click()
    await strategyEditor.getByRole('button', { name: 'Native options', exact: true }).click()
    const native = strategyEditor.getByRole('textbox', { name: 'Native options' })
    await expect(native).toHaveValue(new RegExp(`blob=asset_${blobID}:repeats=1`))
    expect(await native.inputValue()).not.toContain('405549')
    await strategyEditor.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row(name)).toBeVisible()
    await assets.click()
    await expect(row(blobID).getByRole('button', { name: 'Delete QUIC blob', exact: true })).toBeDisabled()
    await page.getByRole('tab', { name: 'Strategies', exact: true }).click()

    const file = page.waitForEvent('download')
    await row(name).getByRole('button', { name: 'Export', exact: true }).click()
    const transfer = JSON.parse(await fs.readFile(await (await file).path(), 'utf8'))
    expect(transfer.blobAssets).toEqual({ [blobID]: blob })
    expect(transfer.strategy.definition.profiles[0].quicBlobRef).toBe(blobID)
    await row(name).getByRole('button', { name: 'Delete strategy', exact: true }).click()
    await dialog.getByRole('button', { name: 'Delete strategy', exact: true }).click()
    await expect(row(name)).toHaveCount(0)
    await assets.click()
    await row(blobID).getByRole('button', { name: 'Delete QUIC blob', exact: true }).click()
    await dialog.getByRole('button', { name: 'Delete QUIC blob', exact: true }).click()
    await expect(row(blobID)).toHaveCount(0)
  })

  test(`${mode} edits reusable Zapret strategies and selects one DNS transport`, async ({ page }) => {
    test.setTimeout(90_000)
    await page.addInitScript(layout => window.localStorage.setItem('sui:ui:mode', layout), mode)
    await login(page)
    await enableComponent(page, 'zapret')
    await page.goto('zapret')
    const name = `${mode} resolver strategy`
    const direct = `zapret-${mode}-direct`
    const listID = `${mode}-resolver-hosts`
    const row = (title: string) => page.getByRole('listitem').filter({ has: page.getByText(title, { exact: true }) })
    const catalog = async () => {
      const body = await (await page.request.get(strategies)).json()
      expect(body.success, body.msg).toBe(true)
      return body.obj
    }
    const draft = { name, profiles: [{ id: 'tls', protocol: 'tcp', ports: [443], payload: 'tls_client_hello', splitAt: 9 }] }
    const base = await catalog()
    const forbidden = await page.request.post(strategies, {
      headers: mutationHeaders(), data: { action: 'create', expectedRevision: base.revision, draft },
    })
    expect(forbidden.status()).toBe(403)

    await page.getByRole('tab', { name: 'Lists & assets', exact: true }).click()
    await page.getByRole('button', { name: 'New native list', exact: true }).click()
    const listDialog = page.getByRole('dialog')
    await listDialog.getByRole('textbox', { name: 'List ID', exact: true }).fill(listID)
    await listDialog.getByRole('textbox', { name: 'Entries', exact: true }).fill('resolver.example')
    await listDialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row(listID)).toBeVisible()

    await page.getByRole('button', { name: 'New strategy', exact: true }).click()
    const strategyEditor = page.getByTestId('zapret-strategy-editor')
    let dialog = strategyEditor
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(name)
    await dialog.getByRole('button', { name: 'TLS/TCP preset' }).click()
    await dialog.getByText('Native filters', { exact: true }).click()
    const visualList = dialog.getByRole('combobox', { name: 'Include domains: shared list', exact: true })
    await visualList.press('Enter')
    await page.getByRole('option', { name: listID, exact: true }).click()
    await visualList.press('Escape')
    await dialog.getByRole('button', { name: 'Native options' }).click()
    const native = dialog.getByRole('textbox', { name: 'Native options' })
    await expect(native).toHaveValue(/--filter-tcp=443,853/)
    const text = await native.inputValue()
    expect(text).not.toContain('--hostlist-domains')
    const rawList = dialog.getByRole('combobox', { name: 'Include domains: shared list', exact: true })
    await expect(rawList).toHaveValue(listID)
    await dialog.getByRole('button', { name: 'Profiles', exact: true }).click()
    await dialog.getByRole('button', { name: 'Native options' }).click()
    await expect(native).toHaveValue(text)
    await expect(rawList).toHaveValue(listID)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row(name)).toBeVisible()
    await page.getByRole('tab', { name: 'Lists & assets', exact: true }).click()
    await expect(row(listID).getByRole('button', { name: 'Delete native list' })).toBeDisabled()
    await page.getByRole('tab', { name: 'Strategies', exact: true }).click()

    const file = page.waitForEvent('download')
    await row(name).getByRole('button', { name: 'Export', exact: true }).click()
    const transfer = JSON.parse(await fs.readFile(await (await file).path(), 'utf8'))
    expect(transfer.strategy.raw).toBe(text)
    expect(transfer.strategy.listRefs).toEqual({ 'profile-1': { hostList: listID } })
    expect(transfer.lists).toEqual({ [listID]: { kind: 'hostList', entries: ['resolver.example'] } })

    await row(name).getByRole('button', { name: 'Clone strategy' }).click()
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row(`${name} (copy)`)).toBeVisible()
    await row(`${name} (copy)`).getByRole('button', { name: 'Delete strategy' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete strategy' }).click()
    await expect(row(`${name} (copy)`)).toHaveCount(0)

    const change = async (data: Record<string, unknown>) => (await page.request.post(strategies, {
      headers: mutationHeaders(await csrfToken(page)), data,
    })).json()
    const current = await catalog()
    const strategy = Object.keys(current.catalog.records).find(id => current.catalog.records[id].name === name)
    if (!strategy) throw new Error('Saved strategy was not returned by the Panel')
    expect(current.catalog.records[strategy].raw).toBe(text)
    const stale = await change({ action: 'create', expectedRevision: base.revision, draft })
    expect(stale.success).toBe(false)
    expect(stale.msg).toContain('catalog changed')

    await row(name).getByRole('button', { name: 'Edit strategy' }).click()
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill(`${name} edited`)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(row(`${name} edited`)).toBeVisible()

    // Browser fixture has no installed broker. Exercise real retained OFF
    // intent and its reference guard; installed tests qualify live admission.
    const save = async (action: string, data: unknown) => (await page.request.post('api/save', {
      headers: mutationHeaders(await csrfToken(page)), form: { object: 'outbounds', action, data: JSON.stringify(data) },
    })).json()
    const outbound = { type: 'direct', tag: direct, tcp_fast_open: true,
      zapret: { outboundRef: direct, enabled: false, strategyRef: strategy } }
    try {
      const added = await save('new', outbound)
      expect(added.success, added.msg).toBe(true)
      const referenced = await catalog()
      expect(referenced.references).toContainEqual(expect.objectContaining({ outboundRef: direct, strategyRef: strategy, state: 'off' }))
      const rejected = await change({ action: 'delete', expectedRevision: referenced.revision, id: strategy })
      expect(rejected.success).toBe(false)
      expect(rejected.msg).toContain(direct)
      await page.reload()
      await expect(row(`${name} edited`).getByRole('button', { name: 'Delete strategy' })).toBeDisabled()

      await page.goto('outbounds')
      const outboundRow = (mode === 'classic' ? page.locator('.outbounds__card') : page.getByRole('row'))
        .filter({ has: page.getByText(direct, { exact: true }) })
      await outboundRow.getByRole('button', { name: 'Edit', exact: true }).click()
      dialog = page.getByRole('dialog')
      await expect(dialog.getByText('Protocols and IP families depend on the installed profile')).toBeVisible()
      await expect(dialog.getByText(`${name} edited`, { exact: true })).toBeVisible()

      await page.goto('dns')
      await page.getByRole('button', { name: 'Add Dns Server', exact: true }).first().click()
      dialog = page.getByRole('dialog').filter({ hasText: 'Add DNS Server' })
      await dialog.getByRole('combobox', { name: 'Type', exact: true }).press('Enter')
      await page.getByRole('option', { name: 'https', exact: true }).click()
      const transport = dialog.getByRole('combobox', { name: 'Transport via', exact: true })
      await expect(transport).toHaveCount(1)
      await transport.press('Enter')
      await page.getByRole('option', { name: direct, exact: true }).click()
      await expect(dialog.getByText(direct, { exact: true })).toBeVisible()
      await expect(dialog.getByRole('combobox', { name: 'Zapret strategy', exact: true })).toHaveCount(0)
      await expect(dialog.getByText(/Zapret via/)).toHaveCount(0)
    } finally {
      const removed = await save('del', direct)
      expect(removed.success, removed.msg).toBe(true)
      const latest = await catalog()
      const deleted = await change({ action: 'delete', expectedRevision: latest.revision, id: strategy })
      expect(deleted.success, deleted.msg).toBe(true)
      const listDeleted = await change({ action: 'delete-list', expectedRevision: deleted.obj.revision, id: listID })
      expect(listDeleted.success, listDeleted.msg).toBe(true)
    }
  })
}
