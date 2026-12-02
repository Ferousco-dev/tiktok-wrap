export const CHAPTER_IDS = [
  'intro',
  'numbers',
  'peak-hour',
  'personality',
  'top-creators',
  'categories',
  'rewatched',
  'searches',
  'interest-eras',
  'likes',
  'social',
  'active-month',
  'algorithm-taste',
  'age-guess',
  'final-card',
] as const;

export type ChapterId = (typeof CHAPTER_IDS)[number];

export interface Caption {
  headline: string;
  body: string;
}
