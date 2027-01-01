import type { Atom, Fact, Value } from '../../shared/types.ts'
import { getJson } from '../net.ts'

const PUG = 'https://pubchem.ncbi.nlm.nih.gov/rest'

/** Symbol and standard atomic weight, by atomic number, for the elements found in everyday substances. */
const ELEMENTS: Record<number, [string, number]> = {
  1: ['H', 1.008], 3: ['Li', 6.94], 5: ['B', 10.81], 6: ['C', 12.011], 7: ['N', 14.007], 8: ['O', 15.999], 9: ['F', 18.998], 11: ['Na', 22.99], 12: ['Mg', 24.305],
  13: ['Al', 26.982], 14: ['Si', 28.085], 15: ['P', 30.974], 16: ['S', 32.06], 17: ['Cl', 35.45], 19: ['K', 39.098], 20: ['Ca', 40.078], 22: ['Ti', 47.867], 24: ['Cr', 51.996],
  25: ['Mn', 54.938], 26: ['Fe', 55.845], 27: ['Co', 58.933], 28: ['Ni', 58.693], 29: ['Cu', 63.546], 30: ['Zn', 65.38], 33: ['As', 74.922], 34: ['Se', 78.971], 35: ['Br', 79.904],
  47: ['Ag', 107.868], 50: ['Sn', 118.71], 53: ['I', 126.904], 56: ['Ba', 137.327], 78: ['Pt', 195.084], 79: ['Au', 196.967], 80: ['Hg', 200.592], 82: ['Pb', 207.2],
}
const NAMES: Record<string, string> = { H: 'Hydrogen', C: 'Carbon', N: 'Nitrogen', O: 'Oxygen', F: 'Fluorine', Na: 'Sodium', Mg: 'Magnesium', Al: 'Aluminium', Si: 'Silicon', P: 'Phosphorus', S: 'Sulfur', Cl: 'Chlorine', K: 'Potassium', Ca: 'Calcium', Fe: 'Iron', Cu: 'Copper', Zn: 'Zinc', Br: 'Bromine', I: 'Iodine' }

/** More atoms than this is a tangle, not a picture. */
const MOST_ATOMS = 60

/**
 * PubChem's own drawing of the molecule. Hydrogen is folded into its neighbour, the way chemists draw:
 * on carbon it is left out, elsewhere it is written, as in OH.
 */
export function moleculeFrom(compound: any, formula: string): Extract<Value, { shape: 'molecule' }> | null {
  const { atoms, bonds, coords } = compound ?? {}
  const place = coords?.[0]?.conformers?.[0]
  const elements: number[] = atoms?.element ?? []
  if (!place || !elements.length || elements.some((n) => !ELEMENTS[n])) return null
  const at = new Map<number, number>(coords[0].aid.map((aid: number, i: number) => [aid, i]))
  const index = new Map<number, number>(atoms.aid.map((aid: number, i: number) => [aid, i]))
  const pairs: [number, number, number][] = (bonds?.aid1 ?? []).map((a: number, i: number) => [index.get(a)!, index.get(bonds.aid2[i])!, bonds.order[i]])
  const joined = (i: number) => pairs.flatMap(([a, b]) => (a === i ? [b] : b === i ? [a] : []))
  // Hydrogen itself, or an acid without anything to fold into, keeps its atoms.
  const folded = elements.map((n, i) => n === 1 && joined(i).length === 1 && elements[joined(i)[0]] !== 1)
  const kept = elements.flatMap((_, i) => (folded[i] ? [] : [i]))
  if (kept.length > MOST_ATOMS || kept.length < 2) return null
  const renamed = new Map(kept.map((from, to) => [from, to]))
  return {
    shape: 'molecule', formula,
    atoms: kept.map((i): Atom => {
      const symbol = ELEMENTS[elements[i]][0]
      const hydrogens = joined(i).filter((j) => folded[j]).length
      const where = at.get(atoms.aid[i])!
      return { symbol: symbol === 'C' ? 'C' : `${symbol}${hydrogens ? 'H' : ''}${hydrogens > 1 ? hydrogens : ''}`, x: place.x[where], y: -place.y[where] }
    }),
    bonds: pairs.flatMap(([a, b, order]) => (folded[a] || folded[b] ? [] : [[renamed.get(a)!, renamed.get(b)!, Math.min(3, order)] as [number, number, number]])),
  }
}

/** Share of the weight per element, worked out from the atoms themselves. */
export function elementShares(elements: number[]) {
  const weights = new Map<string, number>()
  for (const n of elements) {
    if (!ELEMENTS[n]) return []
    const [symbol, weight] = ELEMENTS[n]
    weights.set(symbol, (weights.get(symbol) ?? 0) + weight)
  }
  const total = [...weights.values()].reduce((a, b) => a + b, 0)
  return [...weights].sort((a, b) => b[1] - a[1]).map(([symbol, w]) => ({ name: NAMES[symbol] ?? symbol, share: Math.round((w / total) * 1000) / 10 }))
}

/** Reported by at least a quarter of those who classified it. Rarer claims are often about mixtures. */
const COMMON = 25

/** The official label of the pure substance: its signal word and what it can do. */
export function ghsHazard(view: any): Pick<Fact, 'value' | 'detail'> | null {
  const sections = (s: any): any[] => [s, ...(s?.Section ?? []).flatMap(sections)]
  const info: any[] = sections(view?.Record).find((s) => s?.TOCHeading === 'GHS Classification')?.Information ?? []
  const said = (name: string) => info.find((i) => i.Name === name)?.Value?.StringWithMarkup?.map((m: any) => String(m.String)) ?? []
  const signal = String(said('Signal')[0] ?? '')
  const at = signal === 'Danger' ? 2 : signal === 'Warning' ? 1 : -1
  if (at < 0) return null
  const effects = [...new Set<string>(said('GHS Hazard Statements').flatMap((s: string) => {
    const [, share, text] = /^H\d+[^:(]*(?:\((?:[><= ]*)([\d.]+)%\))?[^:]*:\s*([^[]+)/.exec(s) ?? []
    return text && (!share || Number(share) >= COMMON) ? [text.trim()] : []
  }))]
  return {
    value: { shape: 'level', steps: ['No signal word', 'Warning', 'Danger'], at, tone: 'status', note: effects.length ? `${effects.slice(0, 3).join('. ')}.` : undefined },
    detail: `The signal word on the label of the pure substance, by the international GHS rules. A product can contain much less of it.${effects.length > 3 ? ` Also: ${effects.slice(3, 7).join('. ')}.` : ''}`,
  }
}

/** Everything about one substance, from its PubChem number. */
export async function chemistryFacts(cid: string): Promise<Fact[]> {
  if (!/^\d+$/.test(cid)) return []
  const [properties, record, hazards] = await Promise.all([
    getJson<any>(`${PUG}/pug/compound/cid/${cid}/property/MolecularFormula,MolecularWeight,IUPACName/JSON`),
    getJson<any>(`${PUG}/pug/compound/cid/${cid}/record/JSON?record_type=2d`).catch(() => null),
    getJson<any>(`${PUG}/pug_view/data/compound/${cid}/JSON?heading=GHS+Classification`).catch(() => null),
  ])
  const about = properties.PropertyTable?.Properties?.[0]
  if (!about) return []
  const source = { name: 'PubChem', url: `https://pubchem.ncbi.nlm.nih.gov/compound/${cid}` }
  const facts: Fact[] = []
  const compound = record?.PC_Compounds?.[0]
  const molecule = moleculeFrom(compound, about.MolecularFormula)
  const detail = [`Formula ${about.MolecularFormula}, ${Number(about.MolecularWeight)} g/mol.`, about.IUPACName && `Systematic name: ${about.IUPACName}.`].filter(Boolean).join(' ')
  facts.push(molecule
    ? { topic: 'structure', label: 'Its molecule', value: molecule, detail, source, confidence: 0.97 }
    : { topic: 'structure', label: 'Formula', value: { shape: 'text', text: about.MolecularFormula }, detail, source, confidence: 0.97 })
  const shares = elementShares(compound?.atoms?.element ?? [])
  if (shares.length > 1) facts.push({ topic: 'elements', label: 'Elements by weight', value: { shape: 'list', items: shares.slice(0, 6) }, detail: 'Worked out from the formula.', source, confidence: 0.97 })
  const hazard = ghsHazard(hazards)
  if (hazard) facts.push({ topic: 'hazard', label: 'Hazard label', ...hazard, source: { ...source, url: `${source.url}#section=GHS-Classification` }, confidence: 0.93 })
  return facts
}
