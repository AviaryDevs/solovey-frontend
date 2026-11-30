import type { DnsServerProposal } from '@/componentSystem/dnsServers'
import { FindDiff } from '@/plugins/utils'

const defaultPorts = { udp: 53, tcp: 53, tls: 853, quic: 853, https: 443, h3: 443 } as const

function canonicalHost(host: string) {
  const bare = host.replace(/^\[(.*)\]$/, '$1').toLowerCase()
  if (!bare.includes(':')) return bare
  try {
    return new URL(`http://[${bare}]/`).hostname.slice(1, -1)
  } catch {
    return bare
  }
}

function normalized(row: Record<string, unknown>, type: DnsServerProposal['type']) {
  const { tag: _tag, type: _type, ...fields } = row
  if (type === 'sdns') return fields
  fields.server = canonicalHost(typeof fields.server === 'string' ? fields.server : '')
  fields.server_port ||= defaultPorts[type]
  if (type === 'https' || type === 'h3') {
    fields.path ||= '/dns-query'
    if (fields.headers && Object.keys(fields.headers).length === 0) delete fields.headers
  }
  if (type !== 'udp' && type !== 'tcp') {
    const tls = { ...(fields.tls as Record<string, unknown> | undefined) }
    tls.enabled = true // Native DNS TLS constructors always enable TLS.
    tls.server_name = canonicalHost(typeof tls.server_name === 'string' && tls.server_name ? tls.server_name : String(fields.server))
    if (tls.insecure === false) delete tls.insecure
    fields.tls = tls
  }
  return fields
}

export function inspectDnsServerProposal(rows: ReadonlyArray<Record<string, unknown>>, proposal: DnsServerProposal) {
  const exact: string[] = []
  const configured: string[] = []
  const selected = normalized(proposal, proposal.type)
  rows.forEach((row, index) => {
    if (row.type !== proposal.type) return
    const existing = normalized(row, proposal.type)
    const sameEndpoint = proposal.type === 'sdns'
      ? existing.stamp === selected.stamp
      : existing.server === selected.server && existing.server_port === selected.server_port && existing.path === selected.path
    if (!sameEndpoint) return
    const tag = typeof row.tag === 'string' && row.tag ? row.tag : String(index)
    if (FindDiff.deepCompare(existing, selected)) exact.push(tag)
    else configured.push(tag)
  })
  return { exact, configured }
}

export function nextDnsServerProposalTag(rows: ReadonlyArray<Record<string, unknown>>, type: DnsServerProposal['type']) {
  const tags = new Set(rows.map(row => row.tag))
  const base = `dns-${type}`
  if (!tags.has(base)) return base
  let suffix = 2
  while (tags.has(`${base}-${suffix}`)) suffix++
  return `${base}-${suffix}`
}
