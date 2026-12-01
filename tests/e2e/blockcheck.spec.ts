import { expect, test } from '@playwright/test'
import { csrfToken, enableComponent, login, mutationHeaders } from './helpers'

for (const layout of ['classic', 'nexus']) {
  test(`${layout} keeps BlockCheck groups and path choices in one host workflow`, async ({ page }, info) => {
    await page.addInitScript(value => window.localStorage.setItem('sui:ui:mode', value), layout)
    await login(page)
    await enableComponent(page, 'observability-extra')
    await enableComponent(page, 'blockcheck')
    await page.goto('hosts/local/diagnostics')
    await expect(page.locator('.diagnostics')).toBeVisible()
    await page.getByRole('button', { name: 'BlockCheck', exact: true }).click()
    await expect(page).toHaveURL(/\/hosts\/local\/blockcheck$/)
    const workflow = page.locator('.blockcheck')
    const select = (label: string) => workflow.getByRole('combobox', { name: label, exact: true })
    async function choose(label: string, option: string) {
      const control = select(label)
      await workflow.locator('.v-select').filter({ has: page.getByRole('combobox', { name: label, exact: true }) }).locator('.v-field').click()
      const menu = page.getByRole('listbox', { name: label, exact: true })
      await menu.getByRole('option', { name: option, exact: true }).click()
      await expect(control).toHaveValue(option)
      await expect(menu).toBeHidden()
    }
    const start = workflow.getByRole('button', { name: 'Check all groups', exact: true })
    await expect(workflow.getByText(/No active HTTP, mixed, or SOCKS ingress/)).toBeVisible()
    await expect(start).toBeDisabled()
    await choose('Path', 'Host baseline')
    await expect(workflow.getByText(/cannot verify that this flow and its DNS/)).toBeVisible()
    await expect(start).toBeDisabled()
    await choose('Path', 'Selected outbound')
    await expect(select('Applied outbound')).toBeVisible()
    await expect(start).toBeDisabled()

    const name = `BlockCheck ${layout} fixture`
    const card = (title: string) => workflow.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    await workflow.getByRole('button', { name: 'New group', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).first().fill(name)
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).last().fill('Fixture origin')
    await dialog.getByRole('textbox', { name: 'Hostname or IP', exact: true }).fill('fixture.example')
    await dialog.getByRole('textbox', { name: 'Role', exact: true }).fill('Controlled fixture')
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(card(name).getByRole('button', { name: 'Check', exact: true })).toBeDisabled()
    await expect(workflow.getByText('fixture.example', { exact: true })).toBeVisible()
    await card(name).getByRole('button', { name: `Actions for ${name}`, exact: true }).click()
    await page.getByText('Edit group', { exact: true }).click()
    await dialog.getByRole('textbox', { name: 'Name', exact: true }).first().fill(`${name} edited`)
    await dialog.getByRole('button', { name: 'Save', exact: true }).click()
    await expect(dialog).toBeHidden()
    await page.reload()
    const edited = card(`${name} edited`)
    await edited.getByRole('button', { name: 'Group details', exact: true }).click()
    await expect(workflow.getByText('fixture.example', { exact: true })).toBeVisible()
    if (layout === 'nexus') await page.setViewportSize({ width: 390, height: 844 })
    const overflows = await edited.evaluate(element => element.scrollWidth > element.clientWidth + 1)
    expect(overflows).toBe(false)
    await workflow.screenshot({ path: info.outputPath(`${layout}-blockcheck.png`) })
    await edited.getByRole('button', { name: `Actions for ${name} edited`, exact: true }).click()
    await page.getByText('Delete group', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Delete group', exact: true }).click()
    await expect(workflow.getByText('fixture.example', { exact: true })).toHaveCount(0)

    const centers = workflow.locator('[data-group-id="telegram-datacenters"]')
    const web = workflow.locator('[data-group-id="telegram"]')
    const title = 'Telegram data centers'
    await expect(centers.getByRole('heading', { name: title, exact: true })).toBeVisible()
    await expect(centers.getByText('Excluded from Check All', { exact: true })).toBeVisible()
    const webTitle = await web.getByRole('heading').textContent()
    await centers.getByRole('button', { name: `Actions for ${title}`, exact: true }).click()
    await page.getByText('Delete group', { exact: true }).click()
    await dialog.getByRole('button', { name: 'Delete group', exact: true }).click()
    await expect(centers).toHaveCount(0)

    await workflow.getByRole('button', { name: 'Restore defaults', exact: true }).click()
    await dialog.locator('.v-field').click()
    await page.getByRole('option', { name: title, exact: true }).click()
    await dialog.getByRole('button', { name: 'Restore defaults', exact: true }).click()
    await expect(centers.getByText('Excluded from Check All', { exact: true })).toBeVisible()
    await expect(web.getByRole('heading')).toHaveText(webTitle ?? '')
    await centers.getByRole('button', { name: 'Group details' }).click()
    await expect(workflow.getByText('149.154.175.53', { exact: true })).toBeVisible()
    await expect(workflow.getByText('91.108.56.130', { exact: true })).toBeVisible()

    const disabled = await page.request.post('api/update/components/blockcheck/disable', {
      headers: mutationHeaders(await csrfToken(page)),
    })
    expect(disabled.ok()).toBeTruthy()
    expect((await disabled.json()).success).toBe(true)
    const denied = await page.request.get('api/components/blockcheck/groups')
    expect(denied.status()).toBe(409)
    await page.goto('hosts/local/diagnostics')
    await expect(page.locator('.diagnostics')).toBeVisible()
    await expect(page.getByRole('button', { name: 'BlockCheck', exact: true })).toHaveCount(0)
  })

  test(`${layout} explains retained BlockCheck observations without inventing endpoint TCP`, async ({ page }, info) => {
    await page.addInitScript(value => window.localStorage.setItem('sui:ui:mode', value), layout)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (value: string) => sessionStorage.setItem('fixture-clipboard', value) },
      })
    })
    if (layout === 'nexus') await page.setViewportSize({ width: 390, height: 844 })
    await login(page)
    await enableComponent(page, 'blockcheck')
    const base = 'api/components/blockcheck'
    const history = await page.request.get(`${base}/history`)
    expect(history.ok()).toBeTruthy()
    expect((await history.json()).obj.runs).toEqual([])

    // Use saved observations as UI fixtures; do not probe external services.
    const ids = ['telegram', 'discord', 'youtube', 'whatsapp']
    const path = { mode: 'OUTBOUND', ref: 'fixture-outbound' }
    const startedAt = '2026-11-25T18:00:00Z'
    const finishedAt = '2026-11-25T18:00:05Z'
    const row = (target: number, probe: string, stage: string, status: string) => ({
      target, targetRef: `fixture-${target}`, probe, stage, status, elapsedMs: 100,
    })
    const web = { ...row(0, 'https', 'http', 'http_response'), httpStatus: 204, tlsVersion: 'TLS 1.3', tlsVerified: true }
    const rows = [
      [web, { ...row(0, 'tcp', 'tcp', 'unobservable'), reason: 'proxy_connect_not_endpoint_proof' }, row(1, 'stun', 'udp', 'timeout')],
      [web], [row(0, 'https', 'tls', 'connection_reset')], [row(0, 'https', 'tcp', 'unsupported')],
    ]
    const groups = ids.map((groupId, index) => ({
      report: { job: { jobId: `report-${groupId}`, phase: 'COMPLETED' }, path, groupId, groupRevision: 'fixture-v1', family: 'ipv4',
        pathEvidence: { host: { id: 'local' }, generation: 'fixture-core', scope: 'outbound-proxy-connect' }, startedAt, finishedAt, results: rows[index] },
      targets: [{ name: 'Site', host: 'website.fixture.example', role: 'Website' },
        ...(index === 0 ? [{ name: 'Voice', host: 'voice.fixture.example', role: 'Voice (STUN)' }] : [])],
    }))
    const run = { all: true, id: 'fixture', groupIds: ids, path, family: 'ipv4', depth: 'quick', startedAt, finishedAt, phase: 'COMPLETED',
      progress: { groupsDone: 4, totalGroups: 4, probesDone: 6, totalProbes: 6 }, groups }
    const priorRun = (id: string, timestamp: string, generation: string, priorRows: typeof rows) => ({ ...run,
      id, startedAt: timestamp, finishedAt: timestamp, groups: groups.map((entry, index) => ({ ...entry, report: {
        ...entry.report, job: { ...entry.report.job, jobId: `${id}-${ids[index]}` },
        startedAt: timestamp, finishedAt: timestamp, pathEvidence: { ...entry.report.pathEvidence, generation }, results: priorRows[index],
      } })) })
    const previous = priorRun('fixture-previous', '2026-11-25T17:58:00Z', 'fixture-core', [rows[0], rows[2], rows[1], rows[3]])
    const different = priorRun('fixture-other-generation', '2026-11-25T17:59:00Z', 'retired-core', rows)
    const hostPath = { mode: 'HOST_BASELINE' }
    const hostStartedAt = '2026-11-25T17:57:00Z'
    const baselineRun = { ...run, all: false, id: 'fixture-host', groupIds: ['telegram'], path: hostPath,
      startedAt: hostStartedAt, finishedAt: hostStartedAt, progress: { groupsDone: 1, totalGroups: 1, probesDone: 3, totalProbes: 3 }, groups: [{
        ...groups[0], report: { ...groups[0].report, job: { jobId: 'report-host', phase: 'COMPLETED' }, path: hostPath,
          pathEvidence: { host: { id: 'local' }, scope: 'ordinary-host-socket', context: 'host-system-dns' },
          startedAt: hostStartedAt, finishedAt: hostStartedAt,
          results: [row(0, 'https', 'tls', 'connection_reset'), rows[0][1], row(1, 'stun', 'stun', 'unsupported')] },
      }] }
    const stunPath = { mode: 'OUTBOUND', ref: 'fixture-direct' }
    const stunRun = { ...run, all: false, id: 'fixture-stun', groupIds: ['stun-controls'], path: stunPath,
      progress: { groupsDone: 1, totalGroups: 1, probesDone: 2, totalProbes: 2 }, groups: [{
        report: { job: { jobId: 'report-stun', phase: 'COMPLETED' }, path: stunPath, groupId: 'stun-controls', groupRevision: 'fixture-v1', family: 'ipv4',
          pathEvidence: { host: { id: 'local' }, generation: 'fixture-core', scope: 'outbound-pinned-ip' }, startedAt, finishedAt,
          results: [row(0, 'stun', 'stun', 'ok'), row(1, 'stun', 'udp', 'connection_failed')] },
        targets: [{ name: 'Binding response', host: 'binding.fixture.example', role: 'Voice' },
          { name: 'Socket failure', host: 'socket.fixture.example', role: 'Voice' }],
      }] }
    await page.route(`**/${base}/history`, route => route.fulfill({ json: { success: true, msg: '', obj: { version: 1, runs: [run, different, previous, stunRun, baselineRun] } } }))
    await page.goto('hosts/local/blockcheck')
    const workflow = page.locator('.blockcheck')
    await expect(workflow.locator('.overview-counts dd')).toHaveText(['1', '1', '1', '1'])
    const overview = workflow.locator('.result-overview')
    await expect(overview).toContainText(/Group availability changed: 2.*Compared with.*actual path was not confirmed/)
    await overview.locator('.aggregate-changes summary').click()
    const transitions = overview.locator('.aggregate-changes li')
    await expect(transitions).toHaveText([/Discord:\s*Unavailable\s*→\s*Available/, /YouTube:\s*Available\s*→\s*Unavailable/])
    await overview.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-history-comparison.png`) })
    const discordDetails = workflow.locator('[data-group-id="discord"]').getByRole('button', { name: 'Group details' })
    await discordDetails.focus()
    await discordDetails.press('Enter')
    const detailHeader = workflow.locator('.blockcheck-detail-header')
    await expect(detailHeader.getByRole('heading', { name: 'Discord', exact: true })).toBeFocused()
    await expect(workflow.getByText(/Probe availability changed: 1.*Compared with/)).toBeVisible()
    await expect(detailHeader).toContainText('Available')
    const runHistory = page.getByRole('combobox', { name: 'Run history', exact: true })
    await workflow.locator('.v-select').filter({ has: runHistory }).locator('.v-field').click()
    const savedRuns = page.getByRole('listbox', { name: 'Run history', exact: true }).getByRole('option')
    await expect(savedRuns).toHaveCount(3)
    await savedRuns.last().click()
    await expect(detailHeader).toContainText('Unavailable')
    await expect(workflow.locator('[data-group-id="discord"] .v-chip')).toHaveText('Available')
    await detailHeader.getByRole('button', { name: 'Back to groups' }).click()
    await expect(discordDetails).toBeFocused()
    await expect(detailHeader).toHaveCount(0)
    const telegram = workflow.locator('[data-group-id="telegram"]')
    await expect(telegram.getByText('Limited', { exact: true })).toBeVisible()
    await expect(telegram.getByText('Voice (STUN)', { exact: true }).first()).toBeVisible()
    await telegram.getByRole('button', { name: 'Group details' }).click()
    await expect(workflow.locator('[data-stage="tcp"][data-availability="unconfirmed"]').first()).toBeVisible()
    await expect(workflow.getByText(/endpoint TCP handshake was not observed/)).toBeVisible()
    await expect(workflow.getByText('voice.fixture.example', { exact: true })).toBeVisible()
    await workflow.getByRole('button', { name: 'Copy redacted results', exact: true }).click()
    const clipboard = () => page.evaluate(() => sessionStorage.getItem('fixture-clipboard'))
    await expect.poll(clipboard).not.toBeNull()
    const copied = JSON.parse(await clipboard() ?? '{}')
    expect(copied.path).toEqual({ mode: 'OUTBOUND' })
    expect(copied.pathEvidence).toEqual({ scope: 'outbound-proxy-connect' })
    expect(copied.job).toEqual({ phase: 'COMPLETED' })
    expect(copied.durationMs).toBe(5000)
    expect(copied.results[0]).toMatchObject({ probe: 'https', stage: 'http', status: 'http_response', httpStatus: 204, tlsVerified: true })
    expect(copied).not.toHaveProperty('groupId')
    expect(copied.results[0]).not.toHaveProperty('targetRef')
    const losesWidth = await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)
    expect(losesWidth).toBe(false)
    await workflow.locator('#blockcheck-results').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-service-evidence.png`) })

    const compare = page.getByRole('combobox', { name: 'Compare with', exact: true })
    await workflow.locator('.v-select').filter({ has: compare }).locator('.v-field').click()
    await page.getByRole('listbox', { name: 'Compare with', exact: true }).getByRole('option', { name: /Host baseline/ }).click()
    const comparison = workflow.getByRole('region', { name: 'Run comparison', exact: true })
    await expect(comparison).toContainText('Selected outbound')
    await expect(comparison).toContainText('Host baseline')
    await expect(comparison).toContainText('Compared 1 of 3 probes. Observed results differ on 1.')
    await expect(comparison).toContainText('This comparison does not establish a cause.')
    await expect(workflow.getByText('Observed result differs', { exact: true })).toHaveCount(1)
    await expect(telegram.getByText('Limited', { exact: true })).toBeVisible()
    await comparison.scrollIntoViewIfNeeded()
    expect(await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false)
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-cross-path-evidence.png`) })

    await workflow.locator('[data-group-id="stun-controls"]').getByRole('button', { name: 'Group details' }).click()
    const binding = workflow.locator('.target-result').filter({ hasText: 'binding.fixture.example' })
    const socket = workflow.locator('.target-result').filter({ hasText: 'socket.fixture.example' })
    const observedBinding = binding.locator('[data-stage="stun"][data-availability="available"]')
    await expect(observedBinding).toBeVisible()
    await expect(observedBinding).toContainText('STUN Binding')
    await expect(socket.locator('[data-stage="udp"][data-availability="unavailable"]')).toBeVisible()
    await expect(socket.locator('[data-stage="stun"][data-availability="unconfirmed"]')).toContainText('Not observed')
    await workflow.locator('#blockcheck-results').scrollIntoViewIfNeeded()
    expect(await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false)
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-stun-evidence.png`) })
  })

  test(`${layout} opens older saved group and Check All results independently`, async ({ page }, info) => {
    await page.addInitScript(value => window.localStorage.setItem('sui:ui:mode', value), layout)
    if (layout === 'nexus') await page.setViewportSize({ width: 390, height: 844 })
    await login(page)
    await enableComponent(page, 'blockcheck')
    const base = '/api/components/blockcheck/history'
    const actual = await page.request.get(`${base.slice(1)}?view=all`)
    expect(actual.ok()).toBeTruthy()
    expect(await actual.json()).toMatchObject({ success: true, obj: { version: 1, paged: true, runs: expect.any(Array) } })
    const groupId = 'discord'
    const path = { mode: 'OUTBOUND', ref: 'fixture' }
    const run = (id: string, time: string, available: boolean) => {
      const startedAt = `2026-11-25T18:${time}:00Z`, finishedAt = `2026-11-25T18:${time}:01Z`
      return { id, all: true, groupIds: [groupId], path, family: 'ipv4', depth: 'quick', phase: 'COMPLETED', startedAt, finishedAt,
        progress: { groupsDone: 1, totalGroups: 1, probesDone: 1, totalProbes: 1 }, groups: [{
          report: { job: { jobId: `report-${id}`, phase: 'COMPLETED' }, groupId, groupRevision: 'fixture-v1', path, family: 'ipv4',
            pathEvidence: { host: { id: 'local' }, generation: 'fixture-core', scope: 'outbound-pinned-ip' }, startedAt, finishedAt,
            results: [{ target: 0, targetRef: 'service-web', probe: 'https', stage: available ? 'http' : 'tls',
              status: available ? 'http_response' : 'connection_reset', httpStatus: available ? 204 : undefined, elapsedMs: 100 }] },
          targets: [{ name: 'Site', host: 'service.fixture.example', role: 'Website' }],
        }],
      }
    }
    const latest = run('latest', '10', true), previous = run('previous', '00', false)
    await page.route(url => url.pathname.endsWith(base), async route => {
      const { searchParams } = new URL(route.request().url())
      const scope = searchParams.get('view') ?? searchParams.get('groupId')
      const before = searchParams.get('before')
      if (before) expect(before).toBe(`${scope}-cursor`)
      const runs = before ? [previous] : [latest]
      await route.fulfill({ json: { success: true, obj: { version: 1, paged: true, runs, next: scope && !before ? `${scope}-cursor` : undefined } } })
    })
    await page.goto('hosts/local/blockcheck')
    const workflow = page.locator('.blockcheck')
    const olderAll = workflow.getByRole('button', { name: 'Load older Check All runs', exact: true })
    await olderAll.click()
    await expect(olderAll).toHaveCount(0)
    await expect(workflow.locator('.result-overview')).toContainText('Group availability changed: 1')
    const discord = workflow.locator(`[data-group-id="${groupId}"]`)
    await discord.getByRole('button', { name: 'Group details', exact: true }).click()
    const olderGroup = workflow.getByRole('button', { name: 'Load older checks', exact: true })
    await olderGroup.click()
    await expect(olderGroup).toHaveCount(0)
    const select = page.getByRole('combobox', { name: 'Run history', exact: true })
    await workflow.locator('.v-select').filter({ has: select }).locator('.v-field').click()
    const runs = page.getByRole('listbox', { name: 'Run history', exact: true }).getByRole('option')
    await expect(runs).toHaveCount(2)
    await runs.last().click()
    await expect(workflow.locator('.blockcheck-detail-header')).toContainText('Unavailable')
    await expect(discord.locator('.v-chip')).toHaveText('Available')
    expect(await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false)
    await workflow.locator('#blockcheck-results').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-older-history.png`) })
  })

  test(`${layout} keeps streamed HTTPS and TLS evidence on the address actually tried`, async ({ page }, info) => {
    await page.addInitScript(value => window.localStorage.setItem('sui:ui:mode', value), layout)
    if (layout === 'nexus') await page.setViewportSize({ width: 390, height: 844 })
    await login(page)
    await enableComponent(page, 'blockcheck')
    const base = 'api/components/blockcheck'
    const path = { mode: 'OUTBOUND', ref: 'fixture-stream' }
    const groupId = 'discord'
    const startedAt = '2026-11-25T18:01:00Z'
    const finishedAt = '2026-11-25T18:01:01Z'
    // These are browser rendering fixtures, not traffic generated by the Backend.
    await page.route(`**/${base}/options`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      outbounds: [path.ref], resolvers: [], unavailable: { PANEL: 'panel_ingress_not_qualified', HOST_BASELINE: 'host_baseline_not_observable' },
    } } }))
    await page.route(`**/${base}/run/stream`, route => {
      expect(route.request().postDataJSON()).toMatchObject({ groupId, path })
      const cell = { target: 0, targetRef: 'fixture-web', elapsedMs: 120 }
      const rows = [
        { ...cell, probe: 'https-chrome', stage: 'http', status: 'http_response', attemptedAddress: '198.51.100.4',
          addressFamily: 'ipv4', tlsProfile: 'chrome-133', tlsVersion: 'TLS 1.3', tlsVerified: true, httpStatus: 204, httpProtocol: 'HTTP/2', httpResponseStartMs: 0 },
        { ...cell, elapsedMs: 3300, probe: 'https-data', stage: 'transfer', status: 'http_response', attemptedAddress: '198.51.100.4',
          addressFamily: 'ipv4', tlsVersion: 'TLS 1.3', tlsVerified: true, httpStatus: 200, httpResponseStartMs: 12, bodyBytes: 4096,
          bodyExpected: 4096, bodyReadMs: 3100, bodyMaxGapMs: 2700,
          interpretation: { code: 'transfer_pause_observed', confidence: 'observed', alternatives: ['service_or_proxy', 'client_scheduling'] } },
        { ...cell, probe: 'tls13', stage: 'tls', status: 'connection_reset', attemptedAddress: '2001:db8::4', addressFamily: 'ipv6',
          interpretation: { code: 'tls_handshake_incomplete', confidence: 'observed', alternatives: ['intermediary', 'tls_compatibility'] } },
        { ...cell, probe: 'tcp', stage: 'tcp', status: 'unobservable', reason: 'proxy_connect_not_endpoint_proof' },
      ]
      const active = { operationId: 'fixture-address-run', phase: 'RUNNING', cancelSupported: true }
      const done = { ...active, phase: 'COMPLETED', cancelSupported: false }
      const progress = { groupsDone: 0, totalGroups: 1, probesDone: 0, totalProbes: rows.length }
      const finalProgress = { ...progress, groupsDone: 1, probesDone: rows.length }
      const group = { id: groupId, completed: rows.length, total: rows.length }
      const report = { job: { jobId: 'fixture-address-report', phase: 'COMPLETED' }, groupId, groupRevision: 'fixture-v1',
        family: 'any', path, pathEvidence: { host: { id: 'local' }, generation: 'fixture-core', scope: 'outbound-proxy-connect' }, startedAt, finishedAt }
      const events = [
        { kind: 'started', job: active, progress, startedAt },
        { kind: 'progress', job: active, progress: { ...progress, probesDone: rows.length }, group, rows },
        { kind: 'group', job: active, progress: finalProgress, group, report },
        { kind: 'finished', job: done, progress: finalProgress, startedAt, finishedAt },
      ]
      return route.fulfill({ contentType: 'application/x-ndjson', body: events.map(event => JSON.stringify(event)).join('\n') + '\n' })
    })

    await page.goto(`hosts/local/blockcheck?outbound=${path.ref}`)
    const workflow = page.locator('.blockcheck')
    const card = workflow.locator(`[data-group-id="${groupId}"]`)
    await card.getByRole('button', { name: 'Check', exact: true }).click()
    await card.getByRole('button', { name: 'Group details', exact: true }).click()
    const scopes = workflow.locator('.attempt-scope')
    const ipv4 = scopes.filter({ has: page.getByRole('heading', { name: 'Destination tried: 198.51.100.4', exact: true }) })
    const ipv6 = scopes.filter({ has: page.getByRole('heading', { name: 'Destination tried: 2001:db8::4', exact: true }) })
    const unknown = scopes.filter({ has: page.getByRole('heading', { name: 'Observations without a recorded address', exact: true }) })
    await expect(ipv4.locator('[data-stage="certificate"][data-availability="available"]')).toBeVisible()
    await expect(ipv4).toContainText('Chrome 133 TLS profile')
    await expect(ipv4).toContainText('HTTP/2')
    await expect(ipv4).toContainText('HTTP response began after 0 ms')
    const transfer = ipv4.getByRole('listitem').filter({ hasText: 'HTTPS transfer' })
    await expect(transfer).toContainText('HTTP response began after 12 ms')
    await expect(transfer).toContainText('Body read time: 3.1 s')
    await expect(transfer).toContainText('Longest interval between body reads: 2.7 s')
    await expect(transfer).toContainText('Observed in this probe; cause unknown')
    await expect(transfer).toContainText('There was a pause between body reads in this sample.')
    await expect(ipv4.locator('[data-stage="transfer"][data-availability="available"]')).toBeVisible()
    await expect(ipv6.locator('[data-stage="tls"][data-availability="unavailable"]')).toBeVisible()
    await expect(ipv6.locator('[data-stage="certificate"], [data-stage="http"], [data-stage="transfer"]')).toHaveCount(0)
    await expect(ipv6).not.toContainText('HTTP response began')
    await expect(ipv6).toContainText('The TLS handshake did not finish on the selected path.')
    await expect(unknown.locator('[data-stage="tcp"][data-availability="unconfirmed"]')).toBeVisible()
    await expect(unknown).toContainText('endpoint TCP handshake was not observed')
    expect(await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false)
    await workflow.locator('#blockcheck-results').scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-address-evidence.png`) })
  })

  test(`${layout} distinguishes CDN discovery and verified TLS from a transfer sample`, async ({ page }, info) => {
    await page.addInitScript(value => window.localStorage.setItem('sui:ui:mode', value), layout)
    if (layout === 'nexus') await page.setViewportSize({ width: 390, height: 844 })
    await login(page)
    await enableComponent(page, 'blockcheck')
    const base = 'api/components/blockcheck'
    const path = { mode: 'OUTBOUND', ref: 'fixture-cdn' }
    const groupId = 'youtube'
    const startedAt = '2026-11-28T18:01:00Z'
    const finishedAt = '2026-11-28T18:01:01Z'
    const cdnHost = 'rr1---sn-r8e-fixture.googlevideo.com'
    const catalog = await page.request.get(`${base}/groups`)
    expect(catalog.ok()).toBeTruthy()
    const groupFromBackend = (await catalog.json()).obj.groups.find((group: { id: string }) => group.id === groupId)
    // Deep diagnostics add the CDN probe at runtime for the media redirector.
    const target = groupFromBackend?.targets.findIndex((item: { host: string }) => item.host === 'redirector.googlevideo.com') ?? -1
    expect(target).toBeGreaterThanOrEqual(0)
    await page.route(`**/${base}/options`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      outbounds: [path.ref], resolvers: [], unavailable: { PANEL: 'panel_ingress_not_qualified', HOST_BASELINE: 'host_baseline_not_observable' },
    } } }))
    let attempts = 0
    // Replay observations against the installed catalog and normal UI workflow.
    await page.route(`**/${base}/run/stream`, route => {
      expect(route.request().postDataJSON()).toMatchObject({ groupId, path, depth: 'deep' })
      attempts++
      const sample = attempts === 2
      const row = {
        target, targetRef: 'fixture-youtube-cdn', probe: 'youtube-cdn', elapsedMs: 120,
        attemptedAddress: '198.51.100.4', addressFamily: 'ipv4', cdnHost, cdnRef: 'fixture-cdn-node', cdnSource: 'player',
        tlsVerified: true, tlsVersion: 'TLS 1.3',
        ...(sample
          ? { stage: 'transfer', status: 'http_response', httpStatus: 206, bodyBytes: 65536, bodyExpected: 65536 }
          : { stage: 'tls', status: 'unobservable', reason: 'youtube_cdn_tls_only' }),
      }
      const operationId = `fixture-cdn-${attempts}`
      const active = { operationId, phase: 'RUNNING', cancelSupported: true }
      const done = { ...active, phase: 'COMPLETED', cancelSupported: false }
      const progress = { groupsDone: 0, totalGroups: 1, probesDone: 0, totalProbes: 1 }
      const finalProgress = { ...progress, groupsDone: 1, probesDone: 1 }
      const group = { id: groupId, completed: 1, total: 1 }
      const report = { job: { jobId: operationId, phase: 'COMPLETED' }, groupId, groupRevision: 'fixture-v1',
        family: 'any', path, pathEvidence: { host: { id: 'local' }, generation: 'fixture-core', scope: 'outbound-proxy-connect' }, startedAt, finishedAt }
      const events = [
        { kind: 'started', job: active, progress, startedAt },
        { kind: 'progress', job: active, progress: { ...progress, probesDone: 1 }, group, rows: [row] },
        { kind: 'group', job: active, progress: finalProgress, group, report },
        { kind: 'finished', job: done, progress: finalProgress, startedAt, finishedAt },
      ]
      return route.fulfill({ contentType: 'application/x-ndjson', body: events.map(event => JSON.stringify(event)).join('\n') + '\n' })
    })
    await page.goto(`hosts/local/blockcheck?outbound=${path.ref}`)
    const workflow = page.locator('.blockcheck')
    const depth = page.getByRole('combobox', { name: 'Diagnostic scope', exact: true })
    await workflow.locator('.v-select').filter({ has: depth }).locator('.v-field').click()
    await page.getByRole('option', { name: 'Deep', exact: true }).click()
    const card = workflow.locator(`[data-group-id="${groupId}"]`)
    const check = card.getByRole('button', { name: 'Check', exact: true })
    await check.click()
    await card.getByRole('button', { name: 'Group details', exact: true }).click()
    const details = workflow.locator('.target-result').filter({ hasText: 'redirector.googlevideo.com' })
    await expect(details).toHaveCount(1)
    const scope = details.locator('.attempt-scope').filter({ has: page.getByRole('heading', { name: 'Destination tried: 198.51.100.4', exact: true }) })
    if (!await details.evaluate(element => (element as HTMLDetailsElement).open)) await details.locator('summary').click()
    await expect(scope.locator('[data-stage="discovery"][data-availability="available"]')).toBeVisible()
    await expect(scope.locator('[data-stage="certificate"][data-availability="available"]')).toBeVisible()
    await expect(scope.locator('[data-stage="transfer"][data-availability="unconfirmed"]')).toBeVisible()
    await expect(scope).toContainText('No signed transfer sample was available')
    await expect(scope).toContainText(`Discovered CDN node: ${cdnHost}`)
    await check.click()
    const sampleStage = '[data-stage="transfer"][data-availability="available"]'
    await expect(details.locator(sampleStage)).toBeAttached()
    await expect(check).toBeEnabled()
    if (!await details.evaluate(element => (element as HTMLDetailsElement).open)) await details.locator('summary').click()
    await expect(scope.locator(sampleStage)).toBeVisible()
    await expect(scope.getByRole('listitem').filter({ hasText: 'YouTube video CDN' })).toContainText('65536')
    expect(await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false)
    await scope.scrollIntoViewIfNeeded()
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-video-cdn.png`) })
  })

  test(`${layout} uses the chosen Panel ingress and distinguishes routing from endpoint evidence`, async ({ page }, info) => {
    await page.addInitScript(value => window.localStorage.setItem('sui:ui:mode', value), layout)
    if (layout === 'nexus') await page.setViewportSize({ width: 390, height: 844 })
    await login(page)
    await enableComponent(page, 'blockcheck')
    const base = 'api/components/blockcheck'
    const path = { mode: 'PANEL', ref: 'fixture-ingress-b' }
    const groupId = 'discord'
    const startedAt = '2026-11-25T18:01:00Z'
    const finishedAt = '2026-11-25T18:01:01Z'
    // Keep the real Backend catalog; replay only the path choices and observations.
    await page.route(`**/${base}/options`, route => route.fulfill({ json: { success: true, msg: '', obj: {
      outbounds: ['fixture-direct'], resolvers: ['fixture-resolver'], ingresses: ['fixture-ingress-a', path.ref],
      unavailable: { HOST_BASELINE: 'host_baseline_not_observable' },
    } } }))
    await page.route(`**/${base}/run/stream`, route => {
      const actual = route.request().postDataJSON()
      expect(actual.groupId).toBe(groupId)
      expect(actual.path).toEqual(path)
      const cell = { target: 0, targetRef: 'fixture-web', elapsedMs: 120, dnsContext: 'active-core-dns-with-ingress', answerCount: 1 }
      const rows = [
        { ...cell, probe: 'https', stage: 'http', status: 'http_response', httpStatus: 204,
          tlsVersion: 'TLS 1.3', tlsVerified: true, attemptedAddress: '198.51.100.4', addressFamily: 'ipv4',
          socket: { egress: 'fixture-direct', routeSelectionOnly: true } },
        { ...cell, probe: 'tls13', stage: 'route', status: 'unobservable', reason: 'panel_final_address_unverified' },
        { ...cell, probe: 'tcp', stage: 'tcp', status: 'unsupported' },
      ]
      const active = { operationId: 'fixture-panel-run', phase: 'RUNNING', cancelSupported: true }
      const done = { ...active, phase: 'COMPLETED', cancelSupported: false }
      const progress = { groupsDone: 0, totalGroups: 1, probesDone: 0, totalProbes: rows.length }
      const finalProgress = { ...progress, groupsDone: 1, probesDone: rows.length }
      const group = { id: groupId, completed: rows.length, total: rows.length }
      const report = { job: { jobId: 'fixture-panel-report', phase: 'COMPLETED' }, groupId, groupRevision: 'fixture-v1',
        family: 'any', path, pathEvidence: { host: { id: 'local' }, generation: 'fixture-core', scope: 'panel-local-anonymous-proxy', context: path.ref },
        startedAt, finishedAt }
      const events = [
        { kind: 'started', job: active, progress, startedAt },
        { kind: 'progress', job: active, progress: { ...progress, probesDone: rows.length }, group, rows },
        { kind: 'group', job: active, progress: finalProgress, group, report },
        { kind: 'finished', job: done, progress: finalProgress, startedAt, finishedAt },
      ]
      return route.fulfill({ contentType: 'application/x-ndjson', body: events.map(event => JSON.stringify(event)).join('\n') + '\n' })
    })

    await page.goto('hosts/local/blockcheck')
    const workflow = page.locator('.blockcheck')
    const ingress = workflow.getByRole('combobox', { name: 'Applied ingress', exact: true })
    await expect(ingress).toHaveValue('fixture-ingress-a')
    await expect(workflow.getByRole('combobox', { name: 'DNS server (optional)', exact: true })).toHaveCount(0)
    await workflow.locator('.v-select').filter({ has: page.getByRole('combobox', { name: 'Applied ingress', exact: true }) }).locator('.v-field').click()
    await page.getByRole('option', { name: path.ref, exact: true }).click()
    await expect(ingress).toHaveValue(path.ref)
    const card = workflow.locator(`[data-group-id="${groupId}"]`)
    await expect(workflow.getByRole('button', { name: 'Check all groups', exact: true })).toBeEnabled()
    await card.getByRole('button', { name: 'Check', exact: true }).click()
    await card.getByRole('button', { name: 'Group details', exact: true }).click()
    const scopes = workflow.locator('.attempt-scope')
    const address = scopes.filter({ has: page.getByRole('heading', { name: 'Destination tried: 198.51.100.4', exact: true }) })
    await expect(address.locator('[data-stage="route"][data-availability="available"]')).toBeVisible()
    await expect(address.locator('[data-stage="http"][data-availability="available"]')).toBeVisible()
    await expect(address.locator('[data-stage="tcp"]')).toHaveCount(0)
    await expect(address).toContainText('Route selected fixture-direct; endpoint TCP handshake not observed')
    const unknown = scopes.filter({ has: page.getByRole('heading', { name: 'Observations without a recorded address', exact: true }) })
    await expect(unknown.locator('[data-stage="route"][data-availability="unconfirmed"]')).toBeVisible()
    await expect(unknown).toContainText('exactly one policy-checked address before dispatch')
    await expect(unknown.locator('[data-stage="tls"][data-availability="available"], [data-stage="http"]')).toHaveCount(0)
    await workflow.locator('#blockcheck-results').scrollIntoViewIfNeeded()
    expect(await workflow.evaluate(element => element.scrollWidth > element.clientWidth + 1)).toBe(false)
    await page.screenshot({ path: info.outputPath(`${layout}-blockcheck-panel-ingress-evidence.png`) })
  })
}
