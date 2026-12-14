import { describe, expect, it } from 'vitest'
import type { Product } from '../shared/types'
import { matchCatalogItems } from './item-matcher'

function makeProduct(id: number, itemName: string, category = '', unit = 'Nos', rate = 100): Product {
  return {
    id,
    itemName,
    category,
    unit,
    rate,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  }
}

const sampleCatalog: Product[] = [
  makeProduct(1, 'Black Phenyl 5L', 'Cleaning Chemicals', 'Can', 220),
  makeProduct(2, 'Dishwash Gel 5L', 'Cleaning Chemicals', 'Can', 340),
  makeProduct(3, 'Microfiber Floor Mop', 'Housekeeping Tools', 'Pcs', 190),
  makeProduct(4, 'Garbage Bag Large Roll', 'Disposables', 'Roll', 95),
  makeProduct(5, 'Chafing Fuel Gel 200g', 'Catering Supplies', 'Tin', 45),
  makeProduct(6, 'Aluminium Silver Foil 72m', 'Foils & Wraps', 'Roll', 260),
  makeProduct(7, 'Laundry Detergent Powder', 'Cleaning Chemicals', 'Kg', 85),
]

describe('matchCatalogItems', () => {
  it('returns catalog products and non-duplicate recent items when query is empty', () => {
    const res = matchCatalogItems('', sampleCatalog, ['Black Phenyl 5L', 'Custom Service'])
    expect(res.some((r) => r.kind === 'product' && r.product.itemName === 'Black Phenyl 5L')).toBe(true)
    expect(res.filter((r) => r.kind === 'recent')).toHaveLength(1)
    expect(res.find((r) => r.kind === 'recent')).toMatchObject({ kind: 'recent', name: 'Custom Service' })
  })

  it('prioritizes exact and word matches over semantic matches', () => {
    const res = matchCatalogItems('Dishwash Gel', sampleCatalog, [])
    expect(res[0]).toMatchObject({ kind: 'product', matchType: 'word' })
    if (res[0].kind === 'product') {
      expect(res[0].product.itemName).toBe('Dishwash Gel 5L')
    }
  })

  it('tolerates spelling and Hinglish phonetic typos', () => {
    const phenylRes = matchCatalogItems('fenyl', sampleCatalog, [])
    expect(phenylRes.length).toBeGreaterThan(0)
    expect(phenylRes[0].kind === 'product' && phenylRes[0].product.itemName).toBe('Black Phenyl 5L')

    const detergentRes = matchCatalogItems('deterjent', sampleCatalog, [])
    expect(detergentRes.length).toBeGreaterThan(0)
    expect(detergentRes[0].kind === 'product' && detergentRes[0].product.itemName).toBe('Laundry Detergent Powder')

    const chafingRes = matchCatalogItems('chaffing', sampleCatalog, [])
    expect(chafingRes.length).toBeGreaterThan(0)
    expect(chafingRes[0].kind === 'product' && chafingRes[0].product.itemName).toBe('Chafing Fuel Gel 200g')
  })

  it('finds semantically related items even when typed words do not overlap directly', () => {
    const bartanRes = matchCatalogItems('bartan liquid', sampleCatalog, [])
    expect(bartanRes[0]).toMatchObject({ kind: 'product', matchType: 'semantic' })
    if (bartanRes[0].kind === 'product') {
      expect(bartanRes[0].product.itemName).toBe('Dishwash Gel 5L')
    }

    const kachraRes = matchCatalogItems('kachra bag', sampleCatalog, [])
    expect(kachraRes.some((r) => r.kind === 'product' && r.product.itemName === 'Garbage Bag Large Roll')).toBe(true)

    const pochaRes = matchCatalogItems('pocha', sampleCatalog, [])
    expect(pochaRes.some((r) => r.kind === 'product' && r.product.itemName === 'Microfiber Floor Mop')).toBe(true)

    const rotiWrapRes = matchCatalogItems('roti wrap', sampleCatalog, [])
    expect(rotiWrapRes.some((r) => r.kind === 'product' && r.product.itemName === 'Aluminium Silver Foil 72m')).toBe(true)
  })

  it('returns no matches for totally unrelated product names', () => {
    expect(matchCatalogItems('Granite Floor Tile', sampleCatalog, [])).toEqual([])
    expect(matchCatalogItems('Laptop HDMI Cable', sampleCatalog, [])).toEqual([])
    expect(matchCatalogItems('xyzqwe', sampleCatalog, [])).toEqual([])
  })
})
