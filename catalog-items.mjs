import { abcPackDrawings } from './abc-pack.mjs';
import { registry } from './catalog.mjs';
import { corrugatedDrawings } from './corrugated.mjs';
import { calculate, templates } from './templates.mjs';

const registryAliases = new Map([
  ['gost-9142-a-А', 'gost-9142-a'],
  ['spec-1', 'rigid-base-and-lid'],
  ['spec-9', 'paperbag-gusset'],
  ['spec-12', 'envelope-side'],
  ['spec-19', 'sachet-3'],
  ['spec-20', 'sachet-4'],
  ['spec-29', 'abc-spout'],
  ['spec-33', 'flowpack-lap'],
  ['spec-41', 'cup-artwork'],
  ['spec-42', 'label-cone'],
  ['spec-47', 'label-rectangle'],
  ['spec-48', 'label-ellipse'],
  ['spec-50', 'label-cylinder'],
  ['spec-51', 'label-cone'],
  ['spec-70', 'partition-grid'],
]);

const primary = [...templates, ...abcPackDrawings, ...corrugatedDrawings].map(item => {
  const titles = registry.filter(row => registryAliases.get(row.id) === item.id).map(row => row.name);
  return { ...item, aliases: [item.aliases, ...titles].filter(Boolean).join(' · ') };
});

const primaryIds = new Set(primary.map(item => item.id));
export const catalogItems = [...primary, ...registry.filter(row => !primaryIds.has(row.id) && !registryAliases.has(row.id))];
export const activeTemplates = new Map(primary.filter(item => item.make).map(item => [item.id, item]));

const previousTemplates = new Map([
  ['open-carton-sleeve', { id: 'carton-belly-band', newFields: { window: 0, windowHeight: 24 } }],
  ['tube-wrap', { id: 'label-cylinder' }],
  ['cup-sleeve', { id: 'label-cone' }],
]);

export function validPreset(entry) {
  const previous = previousTemplates.get(entry?.id);
  const model = activeTemplates.get(previous?.id ?? entry?.id);
  if (!model || !entry.values || typeof entry.values !== 'object') return undefined;
  const values = { ...previous?.newFields, ...entry.values };
  const clean = Object.fromEntries(model.params.map(field => [field.key,
    field.defaultForSaved && !Object.hasOwn(values, field.key) ? field.value : values[field.key]]));
  try {
    calculate(model, clean);
    return { id: model.id, values: clean };
  } catch { return undefined; }
}
