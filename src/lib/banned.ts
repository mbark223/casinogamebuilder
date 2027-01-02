const BANNED = /\brewards?\b|\brewarding\b|\bbonus(?:es)?\b|\bfree\b|\b(?<!can )offers?\b|\bpromos?\b|\bpromotions?\b|\bpromo codes?\b|\bdeposits?\b|\bcash ?back\b|\bcredits?\b|\b[\d,]+ spins?\b|[$£€]\s?\d[\d,.]*/gi;
/** Reward or offer wording in a line of ad copy. "What we can offer" is a verb, so it passes. */
export const bannedWords = (text: string): string[] => [...new Set(text.replace(/\s+/g, " ").match(BANNED)?.map((w) => w.toLowerCase()) ?? [])];
