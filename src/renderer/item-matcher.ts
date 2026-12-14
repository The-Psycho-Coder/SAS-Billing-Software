import type { Product } from '../shared/types'

export type ItemMatchType = 'exact' | 'word' | 'typo' | 'semantic' | 'recent'

export type ItemSuggestion =
  | {
      kind: 'product'
      product: Product
      score: number
      matchType: Exclude<ItemMatchType, 'recent'>
      reason?: string
    }
  | {
      kind: 'recent'
      name: string
      score: number
      matchType: 'recent' | 'word' | 'typo' | 'semantic'
      reason?: string
    }

interface SemanticGroup {
  reason: string
  terms: string[]
}

/**
 * Offline product-nature & Indian housekeeping/business synonym clusters so typing
 * Hinglish words, alternate terms, or related product names finds matching Item Master entries.
 */
const SEMANTIC_GROUPS: SemanticGroup[] = [
  {
    reason: 'Floor & phenyl disinfectant',
    terms: [
      'phenyl', 'phenyle', 'fenyl', 'fenil', 'finyl', 'phinyl', 'white phenyl',
      'black phenyl', 'pine phenyl', 'citronella', 'floor cleaner', 'disinfectant',
      'lizol', 'surface cleaner', 'farsh', 'fars', 'floor liquid', 'antiseptic',
      'dettol', 'savlon', 'sanitizer', 'sanitiser', 'concentrate',
    ],
  },
  {
    reason: 'Dishwash & utensil cleaner',
    terms: [
      'dishwash', 'dish wash', 'dishwashing', 'bartan', 'utensil', 'crockery',
      'vim', 'pril', 'odopic', 'liquid gel', 'dish gel', 'dish soap',
      'vessel cleaner', 'kitchen liquid', 'degreaser',
    ],
  },
  {
    reason: 'Toilet & bathroom cleaner',
    terms: [
      'toilet', 'harpic', 'wc', 'commode', 'urinal', 'bathroom', 'washroom',
      'tile cleaner', 'acid', 'tezaab', 'tezab', 'scale remover', 'limescale',
      'sandas', 'urinal cube', 'urinal cake', 'odonil', 'naphthalene', 'mothball',
    ],
  },
  {
    reason: 'Handwash & hygiene soap',
    terms: [
      'handwash', 'hand wash', 'hand soap', 'liquid soap', 'soap', 'sabun',
      'lifebuoy', 'palmolive', 'hand sanitizer', 'foaming soap', 'refill soap',
    ],
  },
  {
    reason: 'Glass & multi-surface spray',
    terms: [
      'glass', 'colin', 'mirror', 'window', 'shisha', 'sheesha', 'kaach',
      'kach', 'multipurpose spray', 'furniture polish', 'mansion', 'wood polish',
    ],
  },
  {
    reason: 'Detergent & fabric care',
    terms: [
      'detergent', 'washing powder', 'laundry', 'surf', 'sarf', 'tide', 'ariel',
      'rin', 'kapde', 'fabric', 'softener', 'comfort', 'bleach', 'ala', 'neel',
      'stain remover', 'liquid detergent',
    ],
  },
  {
    reason: 'Mop & floor wiping tool',
    terms: [
      'mop', 'pocha', 'pochha', 'poncha', 'wipe', 'wiper', 'floor wiper',
      'kitchen wiper', 'squeegee', 'microfiber', 'spin mop', 'bucket mop',
      'wet mop', 'dry mop', 'refill mop', 'stick mop', 'kentucky mop', 'duster',
      'jhaaran', 'jhadan', 'cleaning cloth',
    ],
  },
  {
    reason: 'Broom, brush & scrubber',
    terms: [
      'broom', 'jhadu', 'jhadoo', 'phool jhadu', 'coconut broom', 'seekh jhadu',
      'brush', 'scrub', 'scrubber', 'scotch brite', 'steel wool', 'jhoona',
      'juna', 'sponge', 'pad', 'cobweb', 'toilet brush', 'sink brush',
    ],
  },
  {
    reason: 'Garbage & carry bags',
    terms: [
      'garbage bag', 'trash bag', 'bin bag', 'bin liner', 'dustbin bag',
      'kachra bag', 'kachara', 'waste bag', 'black bag', 'bio bag',
      'compostable bag', 'carry bag', 'polybag', 'plastic bag', 'panni',
      'thaili', 'ziplock', 'zip lock',
    ],
  },
  {
    reason: 'Dustbins & buckets',
    terms: [
      'dustbin', 'trash bin', 'garbage bin', 'waste bin', 'pedal bin', 'drum',
      'bucket', 'balti', 'tub', 'mug', 'magga', 'dustpan', 'supadi', 'soopdi',
    ],
  },
  {
    reason: 'Disposables & tableware',
    terms: [
      'disposable', 'paper cup', 'tea cup', 'chai cup', 'coffee cup', 'water glass',
      'plastic glass', 'ripple cup', 'paper plate', 'dona', 'pattal', 'patravali',
      'buffet plate', 'bagasse', 'areca', 'spoon', 'chamach', 'fork', 'knife',
      'stirrer', 'straw', 'container', 'parcel box', 'lunch box', 'meal tray',
      'thali', 'lid', 'glass', 'bowl', 'katori', 'kullad',
    ],
  },
  {
    reason: 'Foils, wraps & parchment',
    terms: [
      'foil', 'aluminium foil', 'aluminum foil', 'silver foil', 'roti wrap',
      'packing foil', 'cling film', 'cling wrap', 'stretch film', 'shrink wrap',
      'butter paper', 'parchment', 'baking paper', 'food wrap', 'freshwrapp',
      'cello tape', 'tape',
    ],
  },
  {
    reason: 'Tissue & paper napkins',
    terms: [
      'tissue', 'napkin', 'paper napkin', 'kitchen roll', 'kitchen towel',
      'toilet roll', 'toilet paper', 'toilet tissue', 'face tissue', 'facial tissue',
      'c fold', 'm fold', 'n fold', 'interfold', 'serviette', 'wet wipe', 'rumal',
    ],
  },
  {
    reason: 'Chafing fuel & wax',
    terms: [
      'chafing', 'chaffing', 'chafing wax', 'chafing fuel', 'chafing gel',
      'buffet fuel', 'warming gel', 'burner gel', 'catering fuel', 'wax',
      'methanol gel', 'candle', 'tea light', 'burner', 'sterno',
    ],
  },
  {
    reason: 'Air freshener & pest control',
    terms: [
      'air freshener', 'room freshener', 'room spray', 'fragrance', 'perfume',
      'khushboo', 'odor', 'odour', 'hit', 'black hit', 'red hit', 'cockroach',
      'mosquito', 'insecticide', 'mortien', 'mortein', 'good knight', 'repellent',
      'rat glue', 'rat trap',
    ],
  },
  {
    reason: 'Safety & housekeeping wear',
    terms: [
      'gloves', 'hand gloves', 'rubber gloves', 'nitrile', 'latex', 'dastana',
      'mask', 'face mask', 'apron', 'cap', 'hair net', 'bouffant', 'shoe cover',
    ],
  },
  {
    reason: 'Packaging & cartons',
    terms: [
      'carton', 'corrugated', 'box', 'peti', 'dabba', 'packaging', 'bubble wrap',
      'bopp tape', 'packing tape', 'twine', 'sutli', 'rope', 'sack', 'jute bag',
    ],
  },
]

const MIN_NON_EMPTY_SCORE = 42

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase()
    // Separate numbers glued to units like "5ltr" or "500ml" -> "5 ltr", "500 ml"
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/[\/\\\-_&.,()+:'"]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenize(value: string): string[] {
  const norm = normalizeText(value)
  return norm ? norm.split(' ') : []
}

/**
 * Phonetic normalization tuned for English + Indian/Hinglish spelling variations:
 * e.g. phenyl/fenyl/finyl, tezaab/tezab, jhadu/jhadoo, pochha/pocha, wax/vax.
 */
function phoneticKey(token: string): string {
  let s = token.toLocaleLowerCase()
  s = s
    .replace(/ph/g, 'f')
    .replace(/bh/g, 'b')
    .replace(/chh/g, 'ch')
    .replace(/jh/g, 'j')
    .replace(/kh/g, 'k')
    .replace(/gh/g, 'g')
    .replace(/dh/g, 'd')
    .replace(/th/g, 't')
    .replace(/sh/g, 's')
    .replace(/ck/g, 'k')
    .replace(/qu/g, 'k')
    .replace(/w/g, 'v')
    .replace(/y/g, 'i')
    .replace(/z/g, 's')
    .replace(/x/g, 'ks')
    .replace(/c([eiy])/g, 's$1')
    .replace(/c/g, 'k')
    .replace(/q/g, 'k')
    .replace(/ee|ea|ie/g, 'i')
    .replace(/oo|ou/g, 'u')
    .replace(/ai|ei|ay|ey/g, 'e')
    .replace(/au|aw/g, 'o')
    // Collapse repeated letters ("chaffing" == "chafing", "litter" == "liter")
    .replace(/(.)\1+/g, '$1')
  return s
}

function damerauLevenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (m === 0) return n
  if (n === 0) return m
  if (Math.abs(m - n) > 3) return Math.abs(m - n)

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))
  for (let i = 0; i <= m; i++) dp[i][0] = i
  for (let j = 0; j <= n; j++) dp[0][j] = j

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      let val = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, dp[i - 2][j - 2] + 1)
      }
      dp[i][j] = val
    }
  }
  return dp[m][n]
}

interface TokenMatchResult {
  quality: number
  kind: 'exact' | 'prefix' | 'typo' | 'none'
}

function matchSingleToken(queryTok: string, targetTok: string): TokenMatchResult {
  if (!queryTok || !targetTok) return { quality: 0, kind: 'none' }
  if (queryTok === targetTok) return { quality: 1.0, kind: 'exact' }

  if (targetTok.startsWith(queryTok)) {
    const ratio = queryTok.length >= 2 ? 0.9 + Math.min(0.08, queryTok.length / (targetTok.length * 10)) : 0.72
    return { quality: ratio, kind: 'prefix' }
  }
  if (queryTok.length >= 3 && queryTok.startsWith(targetTok) && targetTok.length >= 3) {
    return { quality: 0.86, kind: 'prefix' }
  }

  const maxLen = Math.max(queryTok.length, targetTok.length)
  if (maxLen < 3) return { quality: 0, kind: 'none' }

  const pQuery = phoneticKey(queryTok)
  const pTarget = phoneticKey(targetTok)
  if (pQuery === pTarget && pQuery.length >= 2) {
    return { quality: 0.88, kind: 'typo' }
  }
  if (pQuery.length >= 3 && pTarget.startsWith(pQuery)) {
    return { quality: 0.8, kind: 'typo' }
  }

  const rawDist = damerauLevenshtein(queryTok, targetTok)
  const pDist = damerauLevenshtein(pQuery, pTarget)

  if (rawDist === 1 && maxLen >= 4) {
    return { quality: 0.82, kind: 'typo' }
  }
  if (pDist === 1 && Math.max(pQuery.length, pTarget.length) >= 4) {
    return { quality: 0.78, kind: 'typo' }
  }
  if (rawDist === 2 && maxLen >= 6) {
    return { quality: 0.68, kind: 'typo' }
  }
  if (pDist === 2 && Math.max(pQuery.length, pTarget.length) >= 6) {
    return { quality: 0.64, kind: 'typo' }
  }

  // Substring containment inside longer compound words (e.g. "wash" in "dishwash")
  if (queryTok.length >= 4 && targetTok.includes(queryTok)) {
    return { quality: 0.76, kind: 'prefix' }
  }

  return { quality: 0, kind: 'none' }
}

interface SemanticGroupEntry {
  reason: string
  normalizedTerms: string[]
  singleTokens: string[]
  multiWordPhrases: string[]
}

const PREPARED_GROUPS: SemanticGroupEntry[] = SEMANTIC_GROUPS.map((group) => {
  const normalizedTerms = group.terms.map(normalizeText).filter(Boolean)
  const singleTokens: string[] = []
  const multiWordPhrases: string[] = []
  for (const t of normalizedTerms) {
    if (t.includes(' ')) {
      multiWordPhrases.push(t)
    } else {
      singleTokens.push(t)
    }
  }
  return {
    reason: group.reason,
    normalizedTerms,
    singleTokens,
    multiWordPhrases,
  }
})

function matchSemanticToken(tok: string, term: string): number {
  if (!tok || !term || tok.length < 3) return 0
  if (tok === term) return 1.0
  if (tok.length >= 4 && term.startsWith(tok)) return 0.88
  if (term.length >= 4 && tok.startsWith(term) && tok.length >= term.length) return 0.84

  const pTok = phoneticKey(tok)
  const pTerm = phoneticKey(term)
  if (pTok === pTerm && Math.min(tok.length, term.length) >= 4) return 0.88

  // Only allow edit distance 1 against semantic anchor words when both words are reasonably long,
  // avoiding accidental short-word collisions like "tile" vs "tide".
  if (Math.min(tok.length, term.length) >= 6) {
    if (damerauLevenshtein(tok, term) <= 1 || damerauLevenshtein(pTok, pTerm) <= 1) {
      return 0.8
    }
  }
  return 0
}

/**
 * Checks how strongly a normalized text + its tokens belong to each semantic group.
 */
function findMatchingSemanticGroups(normText: string, tokens: string[]): Map<SemanticGroupEntry, number> {
  const hits = new Map<SemanticGroupEntry, number>()
  if (!normText || tokens.length === 0) return hits

  for (const group of PREPARED_GROUPS) {
    let bestGroupScore = 0

    for (const phrase of group.multiWordPhrases) {
      if (normText.includes(phrase)) {
        bestGroupScore = Math.max(bestGroupScore, 1.0)
      } else {
        const phraseToks = phrase.split(' ')
        let matched = 0
        for (const pt of phraseToks) {
          if (tokens.some((tok) => matchSemanticToken(tok, pt) >= 0.8)) {
            matched += 1
          }
        }
        if (matched === phraseToks.length) {
          bestGroupScore = Math.max(bestGroupScore, 0.92)
        }
      }
    }

    for (const term of group.singleTokens) {
      for (const tok of tokens) {
        const q = matchSemanticToken(tok, term)
        if (q >= 0.8) {
          bestGroupScore = Math.max(bestGroupScore, q)
        }
      }
    }

    if (bestGroupScore > 0) {
      hits.set(group, bestGroupScore)
    }
  }

  return hits
}

interface ScoreResult {
  score: number
  matchType: Exclude<ItemMatchType, 'recent'>
  reason?: string
}

function scoreCandidate(
  queryNorm: string,
  queryTokens: string[],
  queryGroups: Map<SemanticGroupEntry, number>,
  itemName: string,
  category = ''
): ScoreResult | null {
  const nameNorm = normalizeText(itemName)
  if (!nameNorm) return null

  if (nameNorm === queryNorm) {
    return { score: 100, matchType: 'exact' }
  }

  if (nameNorm.startsWith(queryNorm)) {
    return { score: 93, matchType: 'word' }
  }

  if (queryNorm.length >= 3 && nameNorm.includes(queryNorm)) {
    return { score: 87, matchType: 'word' }
  }

  const nameTokens = tokenize(itemName)
  const catTokens = tokenize(category)

  // Lexical + typo score across query tokens
  let totalQuality = 0
  let matchedCount = 0
  let usedTypo = false

  for (const qt of queryTokens) {
    let best: TokenMatchResult = { quality: 0, kind: 'none' }
    for (const nt of nameTokens) {
      const candidate = matchSingleToken(qt, nt)
      if (candidate.quality > best.quality) best = candidate
    }
    // Category tokens count too, at a slight discount so direct item name beats category-only
    for (const ct of catTokens) {
      const candidate = matchSingleToken(qt, ct)
      const discounted = candidate.quality * 0.82
      if (discounted > best.quality) {
        best = { quality: discounted, kind: candidate.kind }
      }
    }
    if (best.quality >= 0.64) {
      matchedCount += 1
      totalQuality += best.quality
      if (best.kind === 'typo') usedTypo = true
    }
  }

  let lexicalScore = 0
  let lexicalType: Exclude<ItemMatchType, 'recent'> = usedTypo ? 'typo' : 'word'

  if (matchedCount > 0) {
    const coverage = matchedCount / queryTokens.length
    const avgQuality = totalQuality / queryTokens.length
    if (coverage === 1) {
      lexicalScore = Math.round(54 + avgQuality * 34)
    } else if (coverage >= 0.5 && avgQuality >= 0.38) {
      lexicalScore = Math.round(34 + avgQuality * 38)
    }
  }

  // Semantic group overlap score
  let semanticScore = 0
  let semanticReason: string | undefined

  if (queryGroups.size > 0) {
    const combinedTargetNorm = normalizeText(`${itemName} ${category}`)
    const combinedTargetTokens = [...nameTokens, ...catTokens]
    const targetGroups = findMatchingSemanticGroups(combinedTargetNorm, combinedTargetTokens)

    let sharedGroups = 0
    let strongestOverlap = 0
    for (const [group, qStrength] of queryGroups.entries()) {
      const tStrength = targetGroups.get(group)
      if (tStrength) {
        sharedGroups += 1
        const strength = qStrength * tStrength
        if (strength > strongestOverlap) {
          strongestOverlap = strength
          semanticReason = group.reason
        }
      }
    }

    if (sharedGroups > 0) {
      // Bonus if an extra word in the query also matched (e.g. "bartan liquid" -> "Dishwash Gel" vs "Dishwash Bar")
      const formBonus = matchedCount > 0 ? Math.min(12, matchedCount * 6) : 0
      semanticScore = Math.min(81, Math.round(48 + strongestOverlap * 16 + (sharedGroups - 1) * 6 + formBonus))
    }
  }

  const bestScore = Math.max(lexicalScore, semanticScore)
  if (bestScore < MIN_NON_EMPTY_SCORE) return null

  if (semanticScore > lexicalScore) {
    return { score: semanticScore, matchType: 'semantic', reason: semanticReason }
  }
  return {
    score: lexicalScore,
    matchType: lexicalType,
    reason: lexicalType === 'typo' ? 'Close spelling' : undefined,
  }
}

/**
 * Matches an invoice item query against Item Master products and historical invoice item names.
 * Returns [] for unrelated queries when query text is non-empty so users are never forced wrong items.
 */
export function matchCatalogItems(
  query: string,
  products: Product[],
  recentItems: string[],
  limit = 12
): ItemSuggestion[] {
  const queryNorm = normalizeText(query)

  if (!queryNorm) {
    const productList: ItemSuggestion[] = products.slice(0, Math.min(10, limit)).map((product) => ({
      kind: 'product',
      product,
      score: 100,
      matchType: 'exact',
    }))
    const masterNames = new Set(products.map((p) => p.itemName.trim().toLocaleLowerCase()))
    const recentList: ItemSuggestion[] = recentItems
      .filter((name) => !masterNames.has(name.trim().toLocaleLowerCase()))
      .slice(0, Math.max(0, limit - productList.length))
      .map((name) => ({
        kind: 'recent',
        name,
        score: 50,
        matchType: 'recent',
      }))
    return [...productList, ...recentList]
  }

  const queryTokens = queryNorm.split(' ')
  const queryGroups = findMatchingSemanticGroups(queryNorm, queryTokens)

  const results: ItemSuggestion[] = []
  const masterNames = new Set<string>()

  for (const product of products) {
    masterNames.add(product.itemName.trim().toLocaleLowerCase())
    const hit = scoreCandidate(queryNorm, queryTokens, queryGroups, product.itemName, product.category)
    if (hit) {
      results.push({
        kind: 'product',
        product,
        score: hit.score,
        matchType: hit.matchType,
        reason: hit.reason,
      })
    }
  }

  for (const name of recentItems) {
    if (masterNames.has(name.trim().toLocaleLowerCase())) continue
    const hit = scoreCandidate(queryNorm, queryTokens, queryGroups, name)
    if (hit) {
      results.push({
        kind: 'recent',
        name,
        // Keep catalog products slightly ahead of uncatalogued recent names on equal scores
        score: Math.max(MIN_NON_EMPTY_SCORE, hit.score - 3),
        matchType: hit.matchType === 'exact' ? 'recent' : hit.matchType,
        reason: hit.reason,
      })
    }
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    if (a.kind !== b.kind) return a.kind === 'product' ? -1 : 1
    const aName = a.kind === 'product' ? a.product.itemName : a.name
    const bName = b.kind === 'product' ? b.product.itemName : b.name
    return aName.localeCompare(bName)
  })

  return results.slice(0, limit)
}
