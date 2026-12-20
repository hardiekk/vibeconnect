import type { MatchQueueEntry } from './types.js';

/**
 * Evaluates mutual compatibility between two waiting queue entries.
 * Returns null if incompatible, or a numeric score (>= 0) for ranking.
 */
export function scoreMatchCompatibility(
  a: MatchQueueEntry,
  b: MatchQueueEntry
): number | null {
  if (a.userId === b.userId) return null;
  if (a.mode !== b.mode) return null;

  if (a.mode === 'premium') {
    // Mutual consensual adult gender preference check
    if (a.genderPreference !== 'any' && b.userGender !== a.genderPreference) {
      return null;
    }
    if (b.genderPreference !== 'any' && a.userGender !== b.genderPreference) {
      return null;
    }

    // Language filter (when explicitly specified and not ANY)
    if (
      a.preferredLanguage &&
      a.preferredLanguage.toUpperCase() !== 'ANY' &&
      a.preferredLanguage.toLowerCase() !== b.userLanguage.toLowerCase()
    ) {
      return null;
    }
    if (
      b.preferredLanguage &&
      b.preferredLanguage.toUpperCase() !== 'ANY' &&
      b.preferredLanguage.toLowerCase() !== a.userLanguage.toLowerCase()
    ) {
      return null;
    }

    // Country filter (when explicitly specified and not ANY)
    if (
      a.preferredCountry &&
      a.preferredCountry.toUpperCase() !== 'ANY' &&
      a.preferredCountry.toUpperCase() !== b.userCountry.toUpperCase()
    ) {
      return null;
    }
    if (
      b.preferredCountry &&
      b.preferredCountry.toUpperCase() !== 'ANY' &&
      b.preferredCountry.toUpperCase() !== a.userCountry.toUpperCase()
    ) {
      return null;
    }
  }

  // Score shared interests as soft preference ranking
  const setB = new Set(b.preferredInterests.map((i) => i.toLowerCase()));
  let overlap = 0;
  for (const interest of a.preferredInterests) {
    if (setB.has(interest.toLowerCase())) {
      overlap += 1;
    }
  }
  return overlap * 10;
}

