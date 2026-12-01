import { defineComponent } from 'vue'
import Data from '@/store/modules/data'
import DomainResolver from '@/components/fields/DomainResolver.vue'
import ZapretEgressStatus from '@/components/fields/ZapretEgressStatus.vue'
import { hasZapretComponent, isZapretDNSTransport, isZapretMASQUERelayDetour, isZapretSocketOwner, readZapretSummary, zapretDialScope, zapretOutboundConflict, zapretUnqualifiedEgressReason, type ZapretCatalogSummary } from '@/features/zapretBinding'

export default defineComponent({
  props: ['dial', 'mode', 'context', 'showDomainResolver', 'domainResolverTags'],
  data() {
    return {
      menu: false,
      zapretCatalog: undefined as ZapretCatalogSummary | undefined,
    }
  },
  computed: {
    outTags(): string[] {
      return [...(Data().outbounds ?? []).map((o:any) => o.tag), ...(Data().endpoints ?? []).map((e:any) => e.tag)]
        .filter(tag => this.context !== 'outbound' || tag !== this.dial.tag)
    },
    dnsTransport(): boolean { return this.context === 'dns' && isZapretDNSTransport(this.dial.type, Data().capabilities) },
    dnsTransportOptions(): { title: string; value: string }[] {
      const tags = this.dial.detour && !this.outTags.includes(this.dial.detour) ? [...this.outTags, this.dial.detour] : this.outTags
      return [{ title: String(this.$t('zapretDial.defaultTransport')), value: '' }, ...tags.map(value => ({ title: value, value }))]
    },
    dnsDetour: {
      get(): string { return this.dial.detour ?? '' },
      set(value: string) { if (value) this.dial.detour = value; else delete this.dial.detour },
    },
    zapretEditor(): boolean { return this.context === 'outbound' && isZapretSocketOwner(this.dial.type) },
    hasZapret(): boolean { return hasZapretComponent() },
    showZapretBinding(): boolean { return this.zapretEditor && (Boolean(this.dial.zapret) || this.hasZapret && !this.dial.detour) },
    zapretMASQUERelay(): boolean { return this.context === 'outbound' && isZapretMASQUERelayDetour(this.dial) },
    zapretUnqualifiedReason(): string | undefined {
      if (!this.hasZapret || this.zapretMASQUERelay || (this.context !== 'outbound' && this.context !== 'endpoint')) return undefined
      return zapretUnqualifiedEgressReason(this.dial.type)
    },
    showZapretEgress(): boolean {
      return this.hasZapret && Boolean(this.dial.detour) && (this.dnsTransport || this.zapretMASQUERelay || this.zapretEditor && !this.showZapretBinding)
    },
    zapretEditorRoute() {
      return this.hasZapret && this.$router.hasRoute('component.zapret')
        ? { name: 'component.zapret', params: { hostId: this.$route.params.hostId } }
        : undefined
    },
    zapretConflict() { return zapretOutboundConflict(this.dial) },
    zapretScope(): string | undefined { return zapretDialScope(this.dial) },
    zapretOn: {
      get(): boolean { return this.dial.zapret?.enabled === true },
      set(enabled: boolean) {
        this.dial.zapret = { outboundRef: this.dial.tag, strategyRef: this.dial.zapret?.strategyRef ?? 'none', enabled }
      },
    },
    zapretStrategy: {
      get(): string { return this.dial.zapret?.strategyRef ?? 'none' },
      set(strategyRef: string) {
        this.dial.zapret = { outboundRef: this.dial.tag, strategyRef, enabled: this.zapretOn }
      },
    },
    zapretChoices(): { title: string; value: string }[] {
      const known = Object.entries(this.zapretCatalog?.catalog.records ?? {}).map(([value, item]) => ({ value, title: item.name }))
      const selected = this.zapretStrategy
      if (selected !== 'none' && !known.some(item => item.value === selected)) known.push({ value: selected, title: selected })
      return [{ value: 'none', title: String(this.$t('zapretDial.noStrategy')) }, ...known.sort((a, b) => a.title.localeCompare(b.title))]
    },
    shouldLoadZapret(): boolean { return this.hasZapret && this.showZapretBinding },
    networkTypes() { return ['wifi', 'cellular', 'ethernet', 'other'] },
    networkStrategies() { return ['fallback', 'hybrid'] },
    networkConflict(): boolean {
      return this.$props.dial.network_strategy != undefined &&
        (this.$props.dial.bind_interface != undefined ||
         this.$props.dial.inet4_bind_address != undefined ||
         this.$props.dial.inet6_bind_address != undefined ||
         this.$props.dial.tcp_fast_open === true)
    },
    networkStrategy: {
      get(): string | undefined {
        return this.$props.dial.network_strategy
      },
      set(v:string | undefined) {
        if (v == undefined || v.length == 0) {
          delete this.$props.dial.network_strategy
          delete this.$props.dial.network_type
          delete this.$props.dial.fallback_network_type
          delete this.$props.dial.fallback_delay
          return
        }
        this.$props.dial.network_strategy = v
        if (v != 'fallback') {
          delete this.$props.dial.fallback_network_type
        }
      }
    },
    connectTimeout: {
      get() { return this.$props.dial.connect_timeout ? parseInt(this.$props.dial.connect_timeout.replace('s','')) : 5 },
      set(newValue:number) { this.$props.dial.connect_timeout = newValue > 0 ? newValue + 's' : '5s' }
    },
    routingMark: {
      get() { return this.$props.dial.routing_mark?.toString() ?? '' },
      set(newValue:string) {
        const trimmed = (newValue ?? '').toString().trim()
        if (trimmed === '' || trimmed === '0' || trimmed === '0x0') {
          delete this.$props.dial.routing_mark
          return
        }
        // A leading zero, base prefix or underscore has meaning in FwMark.
        const decimal = /^[1-9]\d*$/.test(trimmed) ? Number(trimmed) : NaN
        this.$props.dial.routing_mark = Number.isSafeInteger(decimal) ? decimal : trimmed
      }
    },
    fallbackDelayMs: {
      get() { return this.$props.dial.fallback_delay ? parseInt(this.$props.dial.fallback_delay.replace('ms','')) : undefined },
      set(newValue:number | undefined) {
        if (typeof newValue == 'number' && !isNaN(newValue) && newValue > 0 && newValue != 300) this.$props.dial.fallback_delay = `${newValue}ms`
        else delete this.$props.dial.fallback_delay
      }
    },
    optionDetour: {
      get(): boolean { return this.$props.dial.detour != undefined },
      set(v:boolean) { v ? this.$props.dial.detour = this.outTags[0]?? '' : delete this.$props.dial.detour }
    },
    optionBind: {
      get(): boolean { return this.$props.dial.bind_interface != undefined },
      set(v:boolean) { v ? this.$props.dial.bind_interface = '' : delete this.$props.dial.bind_interface }
    },
    optionIPV4: {
      get(): boolean { return this.$props.dial.inet4_bind_address != undefined },
      set(v:boolean) { v ? this.$props.dial.inet4_bind_address = '' : delete this.$props.dial.inet4_bind_address }
    },
    optionIPV6: {
      get(): boolean { return this.$props.dial.inet6_bind_address != undefined },
      set(v:boolean) { v ? this.$props.dial.inet6_bind_address = '' : delete this.$props.dial.inet6_bind_address }
    },
    optionBindNoPort: {
      get(): boolean { return this.$props.dial.bind_address_no_port != undefined },
      set(v:boolean) { v ? this.$props.dial.bind_address_no_port = true : delete this.$props.dial.bind_address_no_port }
    },
    optionProtect: {
      get(): boolean { return this.$props.dial.protect_path != undefined },
      set(v:boolean) { v ? this.$props.dial.protect_path = '' : delete this.$props.dial.protect_path }
    },
    optionTcpKeepAlive: {
      get(): boolean {
        return this.$props.dial.disable_tcp_keep_alive != undefined ||
               this.$props.dial.tcp_keep_alive != undefined ||
               this.$props.dial.tcp_keep_alive_interval != undefined
      },
      set(v:boolean) {
        if (v) {
          this.$props.dial.tcp_keep_alive = '5m'
          this.$props.dial.tcp_keep_alive_interval = '75s'
        } else {
          delete this.$props.dial.disable_tcp_keep_alive
          delete this.$props.dial.tcp_keep_alive
          delete this.$props.dial.tcp_keep_alive_interval
        }
      }
    },
    optionRM: {
      get(): boolean { return this.$props.dial.routing_mark != undefined },
      set(v:boolean) { v ? this.$props.dial.routing_mark = '' : delete this.$props.dial.routing_mark }
    },
    optionRA: {
      get(): boolean { return this.$props.dial.reuse_addr != undefined },
      set(v:boolean) { v ? this.$props.dial.reuse_addr = true : delete this.$props.dial.reuse_addr }
    },
    optionNetns: {
      get(): boolean { return this.$props.dial.netns != undefined },
      set(v:boolean) { v ? this.$props.dial.netns = '' : delete this.$props.dial.netns }
    },
    optionTCP: {
      get(): boolean {
        return this.$props.dial.tcp_fast_open != undefined &&
               this.$props.dial.tcp_multi_path != undefined
      },
      set(v:boolean) {
        if (v) {
          this.$props.dial.tcp_fast_open = false
          this.$props.dial.tcp_multi_path = false
        } else {
          delete this.$props.dial.tcp_fast_open
          delete this.$props.dial.tcp_multi_path
        }
      }
    },
    optionUDP: {
      get(): boolean { return this.$props.dial.udp_fragment != undefined },
      set(v:boolean) { v ? this.$props.dial.udp_fragment = true : delete this.$props.dial.udp_fragment }
    },
    optionCT: {
      get(): boolean { return this.$props.dial.connect_timeout != undefined },
      set(v:boolean) { v ? this.$props.dial.connect_timeout = '5s' : delete this.$props.dial.connect_timeout }
    },
    optionDR: {
      get(): boolean { return this.$props.dial.domain_resolver != undefined },
      set(v:boolean) { v ? (this.dnsTags.length > 0 ? this.$props.dial.domain_resolver = this.dnsTags[0] : delete this.$props.dial.domain_resolver) : delete this.$props.dial.domain_resolver }
    },
    optionNetworkStrategy: {
      get(): boolean {
        return this.$props.dial.network_strategy != undefined ||
               this.$props.dial.network_type != undefined ||
               this.$props.dial.fallback_network_type != undefined ||
               this.$props.dial.fallback_delay != undefined
      },
      set(v:boolean) {
        if (v) {
          this.$props.dial.network_strategy = 'fallback'
        } else {
          delete this.$props.dial.network_strategy
          delete this.$props.dial.network_type
          delete this.$props.dial.fallback_network_type
          delete this.$props.dial.fallback_delay
        }
      }
    },
    dnsTags() {return Data().config.dns?.servers?.map((d:any) => d.tag) ?? []}
  },
  watch: {
    shouldLoadZapret: {
      immediate: true,
      async handler(load: boolean) {
        this.zapretCatalog = undefined
        if (load) this.zapretCatalog = await readZapretSummary()
      },
    },
    'dial.tag'(tag: string) {
      if (this.zapretEditor && this.dial.zapret) this.dial.zapret.outboundRef = tag
    },
  },
  components: { DomainResolver, ZapretEgressStatus }
})
