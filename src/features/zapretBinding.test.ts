import { describe, expect, it, vi } from 'vitest'
import { hasZapretComponent, isZapretDNSTransport, isZapretSocketOwner, zapretDialScope, zapretEgress, zapretOutboundConflict, zapretUnqualifiedEgressReason } from './zapretBinding'
import en from '@/locales/en/zapretDial'
import ru from '@/locales/ru/zapretDial'
import type { RuntimeCapabilities } from '@/types/runtimeCapabilities'

const fixture = vi.hoisted(() => ({ components: [] as object[], capabilities: undefined as RuntimeCapabilities | undefined }))
vi.mock('@/store/modules/data', () => ({ default: () => fixture }))
vi.mock('@/plugins/httputil', () => ({ default: { get: vi.fn() } }))

describe('Zapret Dial Options', () => {
  it('exposes the feature only for an admitted active component', () => {
    expect(hasZapretComponent()).toBe(false)
    fixture.components = [{ id: 'zapret', installed: true, active: true, availableInBinary: false }]
    expect(hasZapretComponent()).toBe(false)
    fixture.components = [{ id: 'zapret', installed: true, active: true, availableInBinary: true }]
    expect(hasZapretComponent()).toBe(true)
  })

  it('explains concrete unqualified paths without reporting them as socket owners', () => {
    const unavailable = {
      tor: 'torEgress', call: 'callEgress', masque: 'masqueEgress', warp: 'masqueEgress',
      wireguard: 'vpnEgress', tailscale: 'vpnEgress', openconnect: 'vpnEgress', 'openvpn-client': 'vpnEgress',
    } as const
    for (const [type, key] of Object.entries(unavailable)) {
      const row = { tag: type, type, server: 'proxy.example.test', server_port: 443 }
      expect(isZapretSocketOwner(type)).toBe(false)
      expect(zapretUnqualifiedEgressReason(type)).toBe(`zapretDial.${key}`)
      expect(zapretOutboundConflict(row)).toBe(`zapretDial.${key}`)
      expect(zapretDialScope(row)).toBeUndefined()
      expect(zapretEgress([], row)).toEqual({ state: 'unqualified' })
      expect(en.zapretDial[key]).toBeTruthy()
      expect(ru.zapretDial[key]).toBeTruthy()
    }
    for (const type of ['direct', 'selector', 'http', 'unknown']) expect(zapretUnqualifiedEgressReason(type)).toBeUndefined()
  })

  it('projects only the fixed IPv4 Naive socket of a native Cronet Core', () => {
    const naive = { type: 'naive', tag: 'proxy', server: '10.23.0.2', server_port: 8443 }
    const capability = { category: 'outbounds', type: 'naive', runtimeType: 'naive', known: true, contextSupported: true,
      registered: true, compiled: true, available: true }
    expect(isZapretSocketOwner(naive.type)).toBe(true)
    expect(zapretOutboundConflict(naive)).toBe('zapretDial.naiveEgress')
    expect(zapretEgress([], naive)).toEqual({ state: 'unqualified' })
    fixture.capabilities = { schema: 'solovey-ui/entity-capabilities/v1', componentProfile: 'full', facts: [capability] }
    try {
      expect(zapretDialScope(naive)).toBe('zapretDial.outerProxyTCP')
      expect(zapretDialScope({ ...naive, quic: true, network: 'tcp' })).toBe('zapretDial.outerProxyQUIC')
      expect(zapretOutboundConflict({ ...naive, quic: 'true' })).toBe('zapretDial.variableTransport')
      for (const server of ['proxy.example.test', '2001:db8::2', '127.0.0.1', '169.254.1.1', '224.0.0.1', '0.0.0.0', '255.255.255.255', '10.023.0.2']) {
        expect(zapretOutboundConflict({ ...naive, server })).toBe('zapretDial.naiveEndpoint')
      }
      expect(zapretOutboundConflict({ ...naive, server_port: undefined })).toBe('zapretDial.fixedEndpoint')
      expect(zapretOutboundConflict({ ...naive, detour: 'underlay' })).toBe('zapretDial.detoured')
      expect(zapretEgress([{ tag: 'underlay', type: 'direct' }], { ...naive, detour: 'underlay' })).toEqual({ state: 'unqualified' })
      expect(zapretEgress([], naive)).toMatchObject({ state: 'known', kind: 'proxy', tag: 'proxy' })
    } finally {
      fixture.capabilities = undefined
    }
  })

  it('derives status from the configured Direct or fixed proxy socket owner', () => {
    const binding = { outboundRef: 'a', enabled: true, strategyRef: 'example-strategy' }
    const proxy = { type: 'http', tag: 'b', server: 'proxy.example.test', server_port: 443, zapret: { ...binding, outboundRef: 'b' } }
    const rows = [{ type: 'direct', tag: 'a', zapret: binding }, proxy,
      { ...proxy, tag: 'hop', detour: 'a' }, { type: 'direct', tag: 'off', zapret: { ...binding, outboundRef: 'off', enabled: false } },
      { type: 'selector', tag: 'group', outbounds: ['b'] }, { type: 'selector', tag: 'dynamic', outbounds: ['a', 'b'], default: 'a' }]
    expect(zapretEgress(rows, 'a')).toMatchObject({ state: 'known', kind: 'direct', binding })
    expect(zapretEgress(rows, 'b')).toMatchObject({ state: 'known', kind: 'proxy', binding: proxy.zapret })
    expect(zapretEgress(rows, 'group')).toMatchObject({ state: 'known', tag: 'b', binding: proxy.zapret })
    expect(zapretEgress(rows, 'hop')).toMatchObject({ state: 'known', tag: 'a', proxied: true, binding })
    expect(zapretEgress(rows, 'off')).toMatchObject({ state: 'known', binding: undefined })
    expect(zapretEgress(rows, 'dynamic')).toEqual({ state: 'dynamic' })
    expect(zapretEgress(rows, { type: 'selector', tag: 'draft', outbounds: ['a'], providers: ['remote'] })).toEqual({ state: 'dynamic' })
    expect(zapretEgress(rows, '')).toEqual({ state: 'unresolved' })
    expect(zapretEgress([...rows, { type: 'direct', tag: 'a' }], 'a')).toEqual({ state: 'unresolved' })
    expect(zapretEgress(rows, { ...proxy, tag: 'hop', detour: 'hop' })).toEqual({ state: 'unresolved' })
    expect(zapretEgress(rows, { ...proxy, tag: 'hop', type: 'socks', detour: 'b' })).toEqual({ state: 'unqualified' })
  })

  it('does not erase conflicting explicit dial intent', () => {
    expect(zapretOutboundConflict({ type: 'direct', detour: '' })).toBeUndefined()
    expect(zapretOutboundConflict({ type: 'direct', detour: 'proxy' })).toBe('zapretDial.detoured')
    for (const mark of [0, '0', '0x000', '0O_00', '0b_0', '0_0', 1073741824, '0x4000_0000', '020000000000', '0X_C0000000']) {
      expect(zapretOutboundConflict({ type: 'direct', routing_mark: mark, netns: '' })).toBeUndefined()
    }
    for (const mark of [1, 4294967296, '0x40000001', '0x1', '0x', '0_', '00e0', null, '', false, ' 0', '+0', '0\n']) {
      expect(zapretOutboundConflict({ type: 'direct', routing_mark: mark })).toBe('zapretDial.markConflict')
    }
    expect(zapretOutboundConflict({ type: 'direct', netns: 'separate' })).toBe('zapretDial.namespaceConflict')
    expect(zapretOutboundConflict({ type: 'direct', netns: null })).toBe('zapretDial.namespaceConflict')
    expect(zapretOutboundConflict({ type: 'direct', protect_path: '' })).toBe('zapretDial.protectPathConflict')
  })

  it('traces MASQUE L4 relay egress without attributing profile registration to it', () => {
    const relay = { type: 'direct', tag: 'relay', zapret: { outboundRef: 'relay', enabled: true, strategyRef: 'relay-udp' } }
    const profile = { type: 'direct', tag: 'profile', zapret: { outboundRef: 'profile', enabled: true, strategyRef: 'profile-tcp' } }
    const masque = { type: 'masque', tag: 'tunnel', use_l4_proxy: true, use_http2: true, detour: relay.tag, profile: { detour: profile.tag } }
    const capability = { category: 'outbounds', type: 'masque', runtimeType: 'masque', known: true, contextSupported: true,
      registered: true, compiled: true, available: true }
    const rows = [relay, profile]
    expect(zapretEgress(rows, masque)).toEqual({ state: 'unqualified' })
    fixture.capabilities = { schema: 'solovey-ui/entity-capabilities/v1', componentProfile: 'full', facts: [capability] }
    try {
      expect(zapretEgress(rows, masque)).toEqual({ state: 'known', tag: relay.tag, kind: 'direct', proxied: true, binding: relay.zapret, masqueRelay: true })
      expect(zapretEgress([{ ...relay, zapret: { ...relay.zapret, enabled: false } }, profile], masque)).toMatchObject({ state: 'known', tag: relay.tag, binding: undefined, masqueRelay: true })
      expect(zapretEgress(rows, { ...masque, use_l4_proxy: false })).toEqual({ state: 'unqualified' })
      expect(zapretEgress(rows, { ...masque, detour: '' })).toEqual({ state: 'unqualified' })
      expect(zapretEgress([profile], masque)).toEqual({ state: 'unresolved' })
      expect(zapretEgress([...rows, relay], masque)).toEqual({ state: 'unresolved' })
      expect(zapretEgress([{ ...relay, type: 'socks' }, profile], masque)).toEqual({ state: 'unqualified' })
      expect(isZapretSocketOwner(masque.type)).toBe(false)
      expect(zapretOutboundConflict(masque)).toBe('zapretDial.masqueEgress')
    } finally {
      fixture.capabilities = undefined
    }
  })

  it('lets the installed Host validate source addresses and interface together', () => {
    const bound = { type: 'direct', bind_interface: 'eth0', inet4_bind_address: '198.18.0.5', inet6_bind_address: '2001:db8:1::5' }
    expect(zapretOutboundConflict(bound)).toBeUndefined()
    expect(zapretOutboundConflict({ ...bound, routing_mark: 12 })).toBe('zapretDial.markConflict')
  })

  it('keeps the binding on fixed proxy sockets, including their exact endpoint requirements', () => {
    const http = { type: 'http', server: 'proxy.example.test', server_port: 443 }
    const hy2 = { ...http, type: 'hysteria2' }
    expect(zapretOutboundConflict(http)).toBeUndefined()
    expect(zapretOutboundConflict({ ...hy2, server_ports: [], realm: null })).toBeUndefined()
    expect(zapretOutboundConflict({ ...http, detour: 'underlay' })).toBe('zapretDial.detoured')
    for (const server_ports of ['443:445', ['443:445', '446:447']]) {
      const hopping = { ...hy2, server_port: undefined, server_ports }
      expect(zapretOutboundConflict(hopping)).toBeUndefined()
      expect(zapretDialScope(hopping)).toBe('zapretDial.outerQUICHopping')
      expect(zapretOutboundConflict({ ...hopping, server: '' })).toBe('zapretDial.fixedEndpoint')
    }
    expect(zapretOutboundConflict({ ...hy2, server_port: undefined, server_ports: [] })).toBe('zapretDial.fixedEndpoint')
    expect(zapretOutboundConflict({ ...hy2, realm: {} })).toBe('zapretDial.realm')
    const hy1 = { ...http, type: 'hysteria', obfs: 'fixture' }
    expect(zapretDialScope(hy1)).toBe('zapretDial.outerQUIC')
    expect(zapretDialScope({ ...hy1, server_port: undefined, server_ports: '443:445' })).toBe('zapretDial.outerQUICHopping')
    expect(zapretOutboundConflict({ ...hy1, server_port: undefined })).toBe('zapretDial.fixedEndpoint')
    expect(zapretOutboundConflict({ ...http, server_port: '' })).toBe('zapretDial.fixedEndpoint')
    for (const type of ['selector', 'urltest', 'failover', 'wireguard', undefined]) expect(isZapretSocketOwner(type)).toBe(false)
    expect(Object.keys(ru.zapretDial).sort()).toEqual(Object.keys(en.zapretDial).sort())
  })

  it('uses one explicit detour control for plain and encrypted remote DNS', () => {
    for (const type of ['tcp', 'udp', 'quic', 'h3', 'https', 'tls']) expect(isZapretDNSTransport(type)).toBe(true)
    for (const type of ['local', 'hosts', 'fakeip', 'resolved', undefined]) expect(isZapretDNSTransport(type)).toBe(false)
  })

  it('offers the DNSCrypt transport control only when the selected Core supports it', () => {
    const capability = { category: 'dns', type: 'sdns', runtimeType: 'sdns', known: true, contextSupported: true, registered: true, compiled: true, available: true }
    const snapshot = { schema: 'solovey-ui/entity-capabilities/v1' as const, componentProfile: 'full' as const, facts: [capability] }
    expect(isZapretDNSTransport('sdns', snapshot)).toBe(true)
    expect(isZapretDNSTransport('sdns', { ...snapshot, facts: [{ ...capability, registered: false, available: false }] })).toBe(false)
    expect(isZapretDNSTransport('sdns')).toBe(false)
    expect(isZapretDNSTransport('fallback', snapshot)).toBe(false)
    expect(en.zapretDial.requiresDNSCryptUDP).toMatch(/does not retry over TCP/)
    expect(ru.zapretDial.requiresDNSCryptUDP).toMatch(/Повтора по TCP нет/)
  })

  it('projects Mieru port scopes and the fixed Sudoku TCP endpoint', () => {
    const endpoint = { server: 'proxy.example.test', server_port: 443 }
    const mieru = { ...endpoint, type: 'mieru' }
    expect(zapretOutboundConflict(mieru)).toBe('zapretDial.mieruTransport')
    expect(zapretDialScope({ ...mieru, transport: 'TCP' })).toBe('zapretDial.outerMieruTCP')
    const ranged = { ...mieru, transport: 'UDP', server_ports: ['444-446'] }
    expect(zapretDialScope(ranged)).toBe('zapretDial.outerMieruUDP')
    expect(zapretDialScope({ ...ranged, server_port: undefined, server_ports: '444-446' })).toBe('zapretDial.outerMieruUDP')
    expect(zapretOutboundConflict({ ...ranged, server_port: undefined, server_ports: [] })).toBe('zapretDial.fixedEndpoint')
    expect(zapretOutboundConflict({ ...ranged, detour: 'underlay' })).toBe('zapretDial.detoured')
    const sudoku = { ...endpoint, type: 'sudoku', http_mask: { enabled: true, mode: 'ws' } }
    expect(zapretDialScope(sudoku)).toBe('zapretDial.outerProxyTCP')
    expect(zapretOutboundConflict({ ...sudoku, server_port: undefined })).toBe('zapretDial.fixedEndpoint')
    expect(zapretOutboundConflict({ ...sudoku, detour: 'underlay' })).toBe('zapretDial.detoured')
  })

  it('projects the actual outer network, not the logical proxy network', () => {
    const endpoint = { server: 'proxy.example.test', server_port: 443 }
    for (const type of ['vless', 'vmess', 'trojan', 'anytls', 'shadowtls', 'ssh', 'snell']) {
      expect(zapretDialScope({ ...endpoint, type, network: 'udp' })).toBe('zapretDial.outerProxyTCP')
    }
    expect(zapretOutboundConflict({ ...endpoint, type: 'snell', detour: 'underlay' })).toBe('zapretDial.detoured')
    for (const type of ['vless', 'vmess', 'trojan']) {
      expect(zapretDialScope({ ...endpoint, type, transport: {} })).toBe('zapretDial.outerProxyTCP')
      expect(zapretDialScope({ ...endpoint, type, transport: { type: 'ws' } })).toBe('zapretDial.outerProxyTCP')
      expect(zapretDialScope({ ...endpoint, type, transport: { type: 'quic' } })).toBe('zapretDial.outerProxyQUIC')
      expect(zapretDialScope({ ...endpoint, type, transport: { type: 'mkcp' } })).toBe('zapretDial.outerProxyUDP')
      const xhttp = { ...endpoint, type, transport: { type: 'xhttp' } }
      expect(zapretDialScope(xhttp)).toBe('zapretDial.outerProxyTCP')
      expect(zapretDialScope({ ...xhttp, tls: { enabled: true, alpn: ['h2', 'h3'] } })).toBe('zapretDial.outerProxyTCP')
      expect(zapretDialScope({ ...xhttp, tls: { enabled: true, alpn: ['h3', 'h2'] } })).toBe('zapretDial.outerProxyQUIC')
      expect(zapretDialScope({ ...xhttp, tls: { enabled: true, alpn: 'h3' } })).toBe('zapretDial.outerProxyQUIC')
      expect(zapretDialScope({ ...xhttp, tls: { enabled: false, alpn: 'h3' } })).toBe('zapretDial.outerProxyTCP')
      const download = { server: endpoint.server, server_port: endpoint.server_port, tls: { enabled: true, alpn: ['h2'] } }
      expect(zapretDialScope({ ...xhttp, transport: { ...xhttp.transport, download } })).toBe('zapretDial.outerProxyTCP')
      for (const change of [{ detour: 'other' }, { server_port: 8443 }, { tls: { enabled: true, alpn: ['h3'] } }]) {
        expect(zapretOutboundConflict({ ...xhttp, transport: { ...xhttp.transport, download: { ...download, ...change } } })).toBe('zapretDial.xhttpDownload')
      }
      expect(zapretOutboundConflict({ ...endpoint, type, transport: { path: '/socket' } })).toBe('zapretDial.variableTransport')
    }
    expect(zapretDialScope({ ...endpoint, type: 'tuic', network: 'tcp' })).toBe('zapretDial.outerProxyQUIC')
    const trustTunnel = { ...endpoint, type: 'trusttunnel' }
    expect(isZapretSocketOwner(trustTunnel.type)).toBe(true)
    expect(zapretDialScope({ ...trustTunnel, network: 'udp' })).toBe('zapretDial.outerProxyTCP')
    expect(zapretDialScope({ ...trustTunnel, quic: true, network: 'tcp' })).toBe('zapretDial.outerProxyQUIC')
    expect(zapretOutboundConflict({ ...trustTunnel, server_port: undefined })).toBe('zapretDial.fixedEndpoint')
    expect(zapretOutboundConflict({ ...trustTunnel, detour: 'underlay' })).toBe('zapretDial.detoured')
    const socks = { ...endpoint, type: 'socks', network: 'tcp' }
    expect(zapretOutboundConflict(socks)).toBe('zapretDial.socksRelay')
    expect(zapretDialScope(socks)).toBeUndefined()
    expect(zapretDialScope({ ...socks, version: '4a' })).toBe('zapretDial.outerProxyTCP')
    expect(zapretDialScope({ ...socks, udp_over_tcp: true })).toBe('zapretDial.outerProxyTCP')
    const shadowsocks = { ...endpoint, type: 'shadowsocks', network: 'tcp' }
    expect(zapretDialScope(shadowsocks)).toBe('zapretDial.outerProxyTCPUDP')
    expect(zapretDialScope({ ...shadowsocks, multiplex: { enabled: true } })).toBe('zapretDial.outerProxyTCP')
    expect(zapretDialScope({ ...shadowsocks, udp_over_tcp: { enabled: true } })).toBe('zapretDial.outerProxyTCP')
    for (const plugin of ['obfs-local', 'v2ray-plugin']) {
      const withPlugin = { ...shadowsocks, plugin }
      expect(zapretOutboundConflict(withPlugin)).toBeUndefined()
      expect(zapretDialScope(withPlugin)).toBe('zapretDial.outerShadowsocksPlugin')
    }
    expect(zapretOutboundConflict({ ...shadowsocks, plugin: 'external' })).toBe('zapretDial.shadowsocksPlugin')
  })
})
