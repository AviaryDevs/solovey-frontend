import HttpUtils from '@/plugins/httputil'
import Data from '@/store/modules/data'
import { isNativeTCPTransportDraft } from '@/types/transport'
import { hasServerPortRanges } from '@/types/outbounds'
import { runtimeCapability, type RuntimeCapabilities } from '@/types/runtimeCapabilities'

export interface ZapretBinding {
  outboundRef: string
  enabled: boolean
  strategyRef: string
}

type UnqualifiedEgressReason = 'zapretDial.torEgress' | 'zapretDial.callEgress' |
  'zapretDial.vpnEgress' | 'zapretDial.masqueEgress'

export type ZapretOutboundConflict = 'zapretDial.detoured' | 'zapretDial.markConflict' | 'zapretDial.namespaceConflict' |
  'zapretDial.protectPathConflict' | 'zapretDial.realm' |
  'zapretDial.fixedEndpoint' | 'zapretDial.noSocket' | 'zapretDial.naiveEgress' | 'zapretDial.naiveEndpoint' |
  'zapretDial.variableTransport' | 'zapretDial.xhttpDownload' | 'zapretDial.socksRelay' | 'zapretDial.shadowsocksPlugin' | 'zapretDial.mieruTransport' |
  UnqualifiedEgressReason

export interface ZapretCatalogSummary {
  ready: boolean
  catalog: { records: Record<string, { name: string }> }
  references: Array<ZapretBinding & { state: 'off' | 'applied' | 'pending' | 'blocked' }>
}

export function hasZapretComponent() {
  return (Data().components ?? []).some(component => component.id === 'zapret' && component.installed && component.active && component.availableInBinary !== false)
}

export async function readZapretSummary(): Promise<ZapretCatalogSummary | undefined> {
  if (!hasZapretComponent()) return
  const response = await HttpUtils.get('api/components/zapret/strategies')
  if (response.success) return response.obj as ZapretCatalogSummary
}

export function isZapretDNSTransport(type: unknown, capabilities?: RuntimeCapabilities): boolean {
  if (type === 'sdns') return runtimeCapability(capabilities, 'dns', type)?.available === true
  return type === 'tcp' || type === 'udp' || type === 'https' || type === 'tls' || type === 'quic' || type === 'h3'
}

const socketOwners = ['direct', 'http', 'hysteria', 'hysteria2', 'tuic', 'vless', 'vmess', 'trojan', 'anytls', 'shadowtls', 'ssh', 'socks', 'shadowsocks', 'snell', 'trusttunnel', 'mieru', 'sudoku', 'naive'] as const

export function isZapretSocketOwner(type: unknown): type is (typeof socketOwners)[number] {
  return socketOwners.some(owner => owner === type)
}

export function zapretUnqualifiedEgressReason(type: unknown): UnqualifiedEgressReason | undefined {
  switch (type) {
    case 'tor': return 'zapretDial.torEgress'
    case 'call': return 'zapretDial.callEgress'
    case 'warp': case 'masque': return 'zapretDial.masqueEgress'
    case 'wireguard': case 'tailscale': case 'openconnect': case 'openvpn-client': return 'zapretDial.vpnEgress'
  }
}

type EgressRow = Record<string, unknown> & { tag?: string; type?: string; zapret?: ZapretBinding }
type Egress = { state: 'known'; tag: string; kind: 'direct' | 'proxy'; proxied: boolean; binding?: ZapretBinding; masqueRelay?: true } |
  { state: 'dynamic' | 'unresolved' | 'unqualified' }

export function isZapretMASQUERelayDetour(dial: Record<string, unknown>): dial is Record<string, unknown> & { type: 'masque'; detour: string } {
  return dial.type === 'masque' && dial.use_l4_proxy === true && typeof dial.detour === 'string' && dial.detour !== '' &&
    runtimeCapability(Data().capabilities, 'outbounds', 'masque')?.available === true
}

export function isZapretLogicalGroup(type: unknown): boolean {
  return type === 'selector' || type === 'urltest' || type === 'failover' || type === 'core-failover' || type === 'bond'
}

// This describes desired wiring, never a routing decision or a live connection.
export function zapretEgress(rows: readonly EgressRow[], selected: string | EgressRow): Egress {
  const visited = new Set<string>()
  const byTag = new Map<string, EgressRow | undefined>()
  for (const row of rows) {
    if (row.tag) byTag.set(row.tag, byTag.has(row.tag) ? undefined : row)
  }
  let row = typeof selected === 'string' ? byTag.get(selected) : selected
  let proxied = false
  let masqueRelay: true | undefined
  while (row?.tag && !visited.has(row.tag)) {
    const tag = row.tag
    visited.add(tag)
    if (isZapretLogicalGroup(row.type)) {
      // Default order is not the current member; native providers can also
      // populate these groups dynamically. A sole static member is unambiguous.
      if (row.type !== 'selector' && row.type !== 'urltest' || row.use_all_providers === true ||
        (Array.isArray(row.providers) ? row.providers.length > 0 : Boolean(row.providers)) || row.include || row.exclude ||
        !Array.isArray(row.outbounds) || row.outbounds.length !== 1 || typeof row.outbounds[0] !== 'string') return { state: 'dynamic' }
      row = byTag.get(row.outbounds[0])
      continue
    }
    if (isZapretMASQUERelayDetour(row)) {
      // Only the outer QUIC relay is delegated here. Profile bootstrap does not use this dialer.
      const relay = byTag.get(row.detour)
      if (!relay) return { state: 'unresolved' }
      if (relay.type !== 'direct') return { state: 'unqualified' }
      proxied = true
      masqueRelay = true
      row = relay
      continue
    }
    if (!isZapretSocketOwner(row.type)) return { state: 'unqualified' }
    if (row.type !== 'direct' && typeof row.detour === 'string' && row.detour) {
      // A separate, negotiated or plugin-owned socket is not resolved here.
      if (row.type === 'naive' || 'conflict' in outerSocket(row)) return { state: 'unqualified' }
      proxied = true
      row = byTag.get(row.detour)
      continue
    }
    if (zapretOutboundConflict(row)) return { state: 'unqualified' }
    return { state: 'known', kind: row.type === 'direct' ? row.type : 'proxy', tag, proxied,
      ...(masqueRelay ? { masqueRelay } : {}),
      binding: row.zapret?.enabled && row.zapret.outboundRef === tag ? row.zapret : undefined }
  }
  return { state: 'unresolved' }
}

function enabledOption(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'enabled' in value && value.enabled === true
}

function xhttpNetwork(value: unknown): 'tcp' | 'quic' {
  const tls = value as { enabled?: unknown; alpn?: unknown } | null | undefined
  const firstALPN = Array.isArray(tls?.alpn) ? tls.alpn[0] : tls?.alpn
  return tls?.enabled === true && firstALPN === 'h3' ? 'quic' : 'tcp'
}

function isFixedNaiveIPv4(value: unknown): boolean {
  if (typeof value !== 'string') return false
  const parts = value.split('.')
  if (parts.length !== 4 || parts.some(part => !/^(0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255)) return false
  const [first, second] = parts.map(Number)
  // Match the Product's IPv4 unicast check without rejecting private peers.
  return first !== 127 && !(first === 169 && second === 254) && !(first >= 224 && first <= 239) &&
    value !== '0.0.0.0' && value !== '255.255.255.255'
}

function outerSocket(dial: Record<string, unknown>): { network: 'tcp' | 'udp' | 'quic' | 'tcp+udp' | 'shadowsocks-plugin' | 'mieru-tcp' | 'mieru-udp' } | { conflict: ZapretOutboundConflict } {
  const uot = dial.udp_over_tcp === true || enabledOption(dial.udp_over_tcp)
  switch (dial.type) {
    case 'hysteria': return { network: 'quic' }
    case 'hysteria2':
      if (dial.realm != null) return { conflict: 'zapretDial.realm' }
      return { network: 'quic' }
    case 'tuic': return { network: 'quic' }
    case 'naive':
      if (runtimeCapability(Data().capabilities, 'outbounds', 'naive')?.available !== true) return { conflict: 'zapretDial.naiveEgress' }
      if (!isFixedNaiveIPv4(dial.server)) return { conflict: 'zapretDial.naiveEndpoint' }
      if (dial.quic !== undefined && typeof dial.quic !== 'boolean') return { conflict: 'zapretDial.variableTransport' }
      return { network: dial.quic === true ? 'quic' : 'tcp' }
    case 'trusttunnel': return { network: dial.quic === true ? 'quic' : 'tcp' }
    case 'mieru':
      if (dial.transport === 'TCP') return { network: 'mieru-tcp' }
      if (dial.transport === 'UDP') return { network: 'mieru-udp' }
      return { conflict: 'zapretDial.mieruTransport' }
    case 'vless': case 'vmess': case 'trojan': {
      // The editor uses an empty object for native TCP and omits it on save.
      if (dial.transport == null || isNativeTCPTransportDraft(dial.transport)) return { network: 'tcp' }
      const transport = dial.transport as { type?: unknown; download?: unknown }
      switch (transport.type) {
        case 'http': case 'ws': case 'grpc': case 'httpupgrade': return { network: 'tcp' }
        case 'quic': return { network: 'quic' }
        case 'mkcp': return { network: 'udp' }
        case 'xhttp': {
          const network = xhttpNetwork(dial.tls)
          const download = transport.download as Record<string, unknown> | null | undefined
          if (download != null && (download.detour || download.server !== dial.server ||
            download.server_port !== dial.server_port || xhttpNetwork(download.tls) !== network)) {
            return { conflict: 'zapretDial.xhttpDownload' }
          }
          return { network }
        }
        default: return { conflict: 'zapretDial.variableTransport' }
      }
    }
    case 'socks':
      if (dial.version === '4' || dial.version === '4a' ||
        ((dial.version == null || dial.version === '' || dial.version === '5') && uot)) return { network: 'tcp' }
      return { conflict: 'zapretDial.socksRelay' }
    case 'shadowsocks':
      if (dial.plugin === 'obfs-local' || dial.plugin === 'v2ray-plugin') return { network: 'shadowsocks-plugin' }
      if (dial.plugin) return { conflict: 'zapretDial.shadowsocksPlugin' }
      return { network: uot || enabledOption(dial.multiplex) ? 'tcp' : 'tcp+udp' }
    default: return { network: 'tcp' }
  }
}

export function zapretDialScope(dial: Record<string, unknown>): string | undefined {
  if (zapretOutboundConflict(dial)) return
  if (dial.type === 'direct') return 'zapretDial.scope'
  if (dial.type === 'http') return 'zapretDial.outerTCP'
  if (dial.type === 'hysteria' || dial.type === 'hysteria2') {
    return hasServerPortRanges(dial.server_ports) ? 'zapretDial.outerQUICHopping' : 'zapretDial.outerQUIC'
  }
  const socket = outerSocket(dial)
  if ('conflict' in socket) return
  switch (socket.network) {
    case 'tcp': return 'zapretDial.outerProxyTCP'
    case 'udp': return 'zapretDial.outerProxyUDP'
    case 'quic': return 'zapretDial.outerProxyQUIC'
    case 'tcp+udp': return 'zapretDial.outerProxyTCPUDP'
    case 'shadowsocks-plugin': return 'zapretDial.outerShadowsocksPlugin'
    case 'mieru-tcp': return 'zapretDial.outerMieruTCP'
    case 'mieru-udp': return 'zapretDial.outerMieruUDP'
  }
}

const zapretRoutingMarkMask = 0xc0000000
const coreRoutingMark = /^(?:[1-9](?:_?\d)*|0(?:_?[0-7])*|0[xX]_?[0-9a-fA-F](?:_?[0-9a-fA-F])*|0[bB]_?[01](?:_?[01])*|0[oO]_?[0-7](?:_?[0-7])*)$/

function zapretAcceptsRoutingMark(value: unknown): boolean {
  if (value === undefined) return true
  let mark = value
  if (typeof mark === 'string') {
    // Match the providers' base-0 FwMark parsing, including legacy octal.
    if (mark.trim() !== mark || !coreRoutingMark.test(mark)) return false
    const digits = mark.replaceAll('_', '')
    mark = Number(/^0[0-7]/.test(digits) ? '0o' + digits.slice(1) : digits)
  }
  return typeof mark === 'number' && Number.isInteger(mark) && ((mark & zapretRoutingMarkMask) >>> 0) === mark
}

export function zapretOutboundConflict(dial: Record<string, unknown>): ZapretOutboundConflict | undefined {
  if (!isZapretSocketOwner(dial.type)) return zapretUnqualifiedEgressReason(dial.type) ?? 'zapretDial.noSocket'
  if (dial.detour) return 'zapretDial.detoured'
  if (dial.protect_path !== undefined) return 'zapretDial.protectPathConflict'
  if (!zapretAcceptsRoutingMark(dial.routing_mark)) return 'zapretDial.markConflict'
  if (dial.netns !== undefined && dial.netns !== '') return 'zapretDial.namespaceConflict'
  if (dial.type !== 'direct') {
    const socket = outerSocket(dial)
    if ('conflict' in socket) return socket.conflict
    const port = typeof dial.server_port === 'number' || typeof dial.server_port === 'string' ? Number(dial.server_port) : NaN
    if (typeof dial.server !== 'string' || !dial.server.trim()) return 'zapretDial.fixedEndpoint'
    const usesRanges = (dial.type === 'hysteria' || dial.type === 'hysteria2' || dial.type === 'mieru') && hasServerPortRanges(dial.server_ports)
    if (!usesRanges && (!Number.isInteger(port) || port < 1 || port > 65535)) return 'zapretDial.fixedEndpoint'
  }
}
