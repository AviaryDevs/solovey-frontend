import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'

const read = name => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), 'utf8'))
const {version, references, registryProjectionSHA256} = read('.github/solovey-sources.json')
assert.equal(version, 1)
assert.equal(createHash('sha256').update(JSON.stringify({version, references})).digest('hex'), registryProjectionSHA256)

export function sourceReference(role) {
  assert.ok(Object.hasOwn(references, role) && typeof references[role] === 'string', `missing source role: ${role}`)
  return references[role]
}

export const frontendRepository = sourceReference('frontend.repository')
export const productFixtureRepository = sourceReference('product.fixtureRepository')
export const originalProductRepository = read('provenance/source-origin.json').sourceRepo
const legacyOwner = /^([A-Za-z0-9-]+)\/solovey-ui$/.exec(originalProductRepository)?.[1]
assert.ok(legacyOwner, 'invalid retained Product provenance')
export const originalFrontendRepository = `${legacyOwner}/solovey-frontend`
assert.match(frontendRepository, /^[A-Za-z0-9-]+\/solovey-frontend$/)
assert.match(productFixtureRepository, /^[A-Za-z0-9-]+\/solovey-ui$/)

export const isFrontendPin = repository => repository === frontendRepository || repository === originalFrontendRepository
export function componentSourcePaths(id) {
  const canonical = sourceReference(`component-${id}.module`)
  return {canonical, legacy: `github.com/${legacyOwner}/solovey-component-${id}`}
}
