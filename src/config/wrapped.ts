// The first eight are the topic names TikTok uses in its "Manage topics" feed setting.
export const CONTENT_CATEGORIES = [
  'Humor',
  'Dance',
  'Sports',
  'Food',
  'Travel',
  'Nature',
  'Creative Arts',
  'Current Affairs',
  'Music',
  'Football',
  'Technology',
  'Gaming',
  'Fashion & Beauty',
  'Education',
  'Business & Money',
  'Faith',
  'Fitness & Health',
  'Film, TV & Anime',
  'Relationships',
  'Lifestyle',
] as const;

export interface PersonalityDef {
  id: string;
  name: string;
  meaning: string;
}

export const PERSONALITIES: readonly PersonalityDef[] = [
  { id: 'midnight-explorer', name: 'The Midnight Explorer', meaning: 'Activity and curiosity peak late at night' },
  { id: 'curious-rabbit-hole', name: 'The Curious Rabbit Hole', meaning: 'Intense search bursts and wide-ranging curiosity across topics' },
  { id: 'bookmark-hoarder', name: 'The Bookmark Hoarder', meaning: 'Saves and favourites plenty of videos for later with minimal posting' },
  { id: 'group-chat-courier', name: 'The Group-Chat Courier', meaning: 'High sharing and reposting energy, constantly passing videos along' },
  { id: 'loyal-regular', name: 'The Loyal Regular', meaning: 'Returns to the same favourite creators across many months' },
  { id: 'comfort-rewatcher', name: 'The Comfort Rewatcher', meaning: 'Frequently revisits familiar videos that show up multiple times in history' },
  { id: 'comment-section-regular', name: 'The Comment-Section Regular', meaning: 'Active in the comments, leaving frequent reactions and replies' },
  { id: 'selective-curator', name: 'The Selective Curator', meaning: 'Watches heavily while handing out likes sparingly' },
  { id: 'binge-sprinter', name: 'The Binge Sprinter', meaning: 'Concentrates watching into long, unbroken marathon scroll sessions' },
  { id: 'trend-hunter', name: 'The Trend Hunter', meaning: 'Fast-moving interest eras with active engagement and reposts' },
  { id: 'daylight-grazer', name: 'The Daylight Grazer', meaning: 'Steady, bite-sized daytime check-ins rather than late-night marathons' },
  { id: 'silent-observer', name: 'The Silent Observer', meaning: 'High viewing activity relative to likes, comments and shares' },
];

export const AI_LIMITS = {
  maxTextsToClassify: 400,
  maxSamplesInPrompt: 60,
  maxRetries: 1,
} as const;

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
