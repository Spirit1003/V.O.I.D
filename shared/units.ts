/** One way of writing every measure, so that two sources can be compared. */

/** Unit as written, to [metric unit, factor]. Anything unlisted is left as it is, never guessed. */
const METRIC: Record<string, [string, number]> = {
  lb: ['kg', 0.45359237], lbs: ['kg', 0.45359237], pound: ['kg', 0.45359237], pounds: ['kg', 0.45359237],
  oz: ['g', 28.349523], ounce: ['g', 28.349523], ounces: ['g', 28.349523],
  in: ['cm', 2.54], inch: ['cm', 2.54], inches: ['cm', 2.54], ft: ['m', 0.3048], foot: ['m', 0.3048], feet: ['m', 0.3048],
  mile: ['km', 1.609344], miles: ['km', 1.609344], mph: ['km/h', 1.609344],
  kilogram: ['kg', 1], kilograms: ['kg', 1], kilo: ['kg', 1], kilos: ['kg', 1], gram: ['g', 1], grams: ['g', 1], tonne: ['tonnes', 1], tons: ['tonnes', 1],
  metre: ['m', 1], metres: ['m', 1], meter: ['m', 1], meters: ['m', 1], centimetres: ['cm', 1], centimeters: ['cm', 1], kph: ['km/h', 1], kmh: ['km/h', 1],
  $: ['USD', 1], 'us$': ['USD', 1], dollar: ['USD', 1], dollars: ['USD', 1], '€': ['EUR', 1], euro: ['EUR', 1], euros: ['EUR', 1], '£': ['GBP', 1],
}

/** A written unit in its metric form. Currencies are renamed but never converted: a rate has a date, and V.O.I.D has no source for it. */
export function normalise(amount: number, unit: string): { amount: number; unit: string } {
  const known = METRIC[unit.trim().toLowerCase()]
  if (!known) return { amount, unit: unit.trim() }
  return { amount: known[1] === 1 ? amount : Number((amount * known[1]).toPrecision(3)), unit: known[0] }
}

/** Factor to a common base per kind of measure, only for comparing. */
const BASE: Record<string, [string, number]> = {
  g: ['mass', 0.001], kg: ['mass', 1], tonnes: ['mass', 1000],
  mm: ['length', 0.001], cm: ['length', 0.01], m: ['length', 1], km: ['length', 1000],
  days: ['time', 1], weeks: ['time', 7], months: ['time', 30.44], years: ['time', 365.25],
}

/** The size of a measure in its base unit, or in its own unit when that has no relatives. */
export function comparable(amount: number, unit: string): { kind: string; amount: number } {
  const [kind, factor] = BASE[unit] ?? [unit, 1]
  return { kind, amount: amount * factor }
}
