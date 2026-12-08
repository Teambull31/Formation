import type { Card } from './api'

// séance plafonnée : une place pour une carte nouvelle quand les cartes dues remplissent tout, sinon les leçons
// suivantes n'arrivent jamais (vu sur les vraies données : 20 cartes de ci1-ci2 en boucle, ci3 jamais introduite)
export const sessionCards = (cards: Card[], limit?: number) => {
  if (!limit) return cards
  const fresh = cards.find((c) => c.box === null)
  const seen = cards.filter((c) => c.box !== null)
  return fresh && seen.length >= limit ? [...seen.slice(0, limit - 1), fresh] : cards.slice(0, limit)
}
