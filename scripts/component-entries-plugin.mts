import path from 'node:path'
import { normalizePath, type Plugin } from 'vite'

export function componentEntriesPlugin(frontendRoot: string, componentEntries: Array<{id: string; entry: string}>): Plugin {
  const moduleID = 'virtual:solovey-component-entries'
  const resolvedModuleID = '\0' + moduleID

  return {
    name: 'solovey-component-entries',
    resolveId(id) {
      return id === moduleID ? resolvedModuleID : undefined
    },
    load(id) {
      if (id !== resolvedModuleID) return undefined
      const entries = componentEntries.map(({id, entry}) => {
        const specifier = '/' + normalizePath(path.relative(frontendRoot, entry))
        return '  ' + JSON.stringify(id) + ': () => import(' + JSON.stringify(specifier) + ')'
      })
      return `export const componentEntries = {\n${entries.join(',\n')}\n}\n`
    },
  }
}
