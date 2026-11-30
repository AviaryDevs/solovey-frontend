/** A contribution proposes one resolver to the DNS page's normal add flow. */
export type DnsServerProposal =
  | { type: 'udp' | 'tcp'; server: string; server_port: number }
  | { type: 'tls' | 'quic'; server: string; server_port: number; tls: VerifiedDnsTls }
  | { type: 'https' | 'h3'; server: string; server_port: number; path: string; tls: VerifiedDnsTls }
  | { type: 'sdns'; stamp: string }

interface VerifiedDnsTls {
  enabled: true
  server_name: string
}

export interface DnsServerAddActionContext extends Record<string, unknown> {
  readonly firstServer: boolean
  capability(type: DnsServerProposal['type']): { available: boolean; reason?: string }
  inspect(proposal: DnsServerProposal): { exact: string[]; configured: string[] }
  openEditor(proposal: DnsServerProposal): boolean
}
