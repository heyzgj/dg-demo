import type { TemplateInput } from './templateCreation'

// The directory (not the set of previously analysed assets) defines valid PSMs.
export function mergeTemplateServices(
  current: TemplateInput['services'],
  input: string[],
  directory: ReadonlyMap<string, unknown>,
) {
  const services = { ...current }
  const unknown = new Set<string>()
  let added = 0
  for (const psm of input) {
    if (!directory.has(psm)) {
      unknown.add(psm)
    } else if (!Object.hasOwn(services, psm)) {
      services[psm] = { mode: 'online', value: '' }
      added++
    }
  }
  return { services, added, remaining: [...unknown], duplicates: input.length - added - unknown.size }
}
