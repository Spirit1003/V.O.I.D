export function amount(n: number, unit: string): { figure: string; unit: string } {
  if (unit === 'year') return { figure: String(n), unit: '' }
  if (unit === 'USD') return { figure: `$${n % 1 && n < 100 ? n.toFixed(2) : Math.round(n)}`, unit: '' }
  return { figure: new Intl.NumberFormat('en', { maximumFractionDigits: n < 10 ? 2 : 1 }).format(n), unit }
}

export const inline = (n: number, unit: string) => {
  const a = amount(n, unit)
  return a.unit ? `${a.figure} ${a.unit}` : a.figure
}

export const metres = (m: number) => (m >= 1 ? `${Number(m.toPrecision(2))} m` : `${Math.round(m * 100)} cm`)

export const compact = (n: number) => new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(n)
