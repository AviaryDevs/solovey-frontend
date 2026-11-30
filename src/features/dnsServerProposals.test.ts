import { describe, expect, it, vi } from 'vitest'
import type { DnsServerProposal } from '@/componentSystem/dnsServers'
import { inspectDnsServerProposal, nextDnsServerProposalTag } from './dnsServerProposals'

vi.mock('@/locales', () => ({ i18n: {} }))

const doh: DnsServerProposal = {
  type: 'https', server: 'dns.example', server_port: 443, path: '/dns-query',
  tls: { enabled: true, server_name: 'dns.example' },
}

describe('DNS proposal matching', () => {
  it('distinguishes effective defaults, alternate settings, and other endpoints', () => {
    const rows = [
      { tag: 'same', type: 'https', server: 'Dns.Example', headers: {} },
      { ...doh, tag: 'routed', detour: 'proxy' },
      { ...doh, tag: 'bootstrap', domain_resolver: 'bootstrap' },
      { ...doh, tag: 'unverified', tls: { ...doh.tls, insecure: true } },
      { ...doh, tag: 'alternate-path', path: '/filtered' },
      { ...doh, tag: 'alternate-port', server_port: 4443 },
      { ...doh, tag: 'alternate-transport', type: 'h3' },
    ]
    expect(inspectDnsServerProposal(rows, doh)).toEqual({ exact: ['same'], configured: ['routed', 'bootstrap', 'unverified'] })
  })

  it('compares equivalent IPv6 literals without merging UDP and TCP', () => {
    expect(inspectDnsServerProposal([
      { tag: 'literal', type: 'udp', server: '2001:0DB8:0:0::1', server_port: 53 },
      { tag: 'other', type: 'tcp', server: '2001:db8::1' },
    ], { type: 'udp', server: '2001:db8::1', server_port: 53 })).toEqual({ exact: ['literal'], configured: [] })
  })

  it('compares untouched DNSCrypt stamps and allocates an unused draft tag', () => {
    const proposal: DnsServerProposal = { type: 'sdns', stamp: 'sdns://example' }
    const rows = [
      { ...proposal, tag: 'dns-sdns' },
      { ...proposal, tag: 'dns-sdns-2', detour: 'proxy' },
      { ...proposal, tag: 'other', stamp: 'sdns://other' },
    ]
    expect(inspectDnsServerProposal(rows, proposal)).toEqual({ exact: ['dns-sdns'], configured: ['dns-sdns-2'] })
    expect(nextDnsServerProposalTag(rows, 'sdns')).toBe('dns-sdns-3')
    expect(nextDnsServerProposalTag(rows, 'udp')).toBe('dns-udp')
  })
})
