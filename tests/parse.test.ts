import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { classifyPath } from '../src/engine/parse/classify-path';
import { creatorFromLink, parseTikTokDate, videoIdFromLink } from '../src/engine/parse/fields';
import { isUnsafeEntryName, parseArchive } from '../src/engine/parse/archive';
import { ArchiveError, type ParseResult } from '../src/engine/types';
import { buildSampleZip, buildTxtZip, buildUserDataJson, generateUserData } from './fixtures/generate';

const kindCounts = (r: ParseResult) =>
  r.events.reduce<Record<string, number>>((acc, e) => ({ ...acc, [e.kind]: (acc[e.kind] ?? 0) + 1 }), {});

describe('classifyPath', () => {
  it.each([
    [['Activity', 'Video Browsing History', 'VideoList'], 'watch'],
    [['Your Activity', 'Watch History', 'VideoList'], 'watch'],
    [['Activity', 'Like List', 'ItemFavoriteList'], 'like'],
    [['Activity', 'Favorite Videos', 'FavoriteVideoList'], 'favorite'],
    [['Your Activity', 'Reposts', 'RepostList'], 'repost'],
    [['Activity', 'Search History', 'SearchList'], 'search'],
    [['Activity', 'Share History', 'ShareHistoryList'], 'share'],
    [['Comment', 'Comments', 'CommentsList'], 'comment'],
    [['Activity', 'Following List', 'Following'], 'follow'],
    [['Activity', 'Follower List', 'FansList'], 'follower'],
    [['Activity', 'Hashtag', 'HashtagList'], 'hashtag'],
    [['Activity', 'Favorite Sounds', 'FavoriteSoundList'], 'sound'],
    [['Activity', 'Favorite Effects', 'FavoriteEffectsList'], 'effect'],
    [['TikTok Live', 'Watch Live History', 'WatchLiveMap'], 'live'],
    [['Video', 'Videos', 'VideoList'], 'post'],
    [['Video', 'Recently Deleted Posts', 'VideoList'], 'ignored'],
    [['Activity', 'Favorite Collections', 'FavoriteCollectionList'], 'ignored'],
    [['TikTok Live', 'Go Live Settings', 'SettingsMap'], 'ignored'],
    [['Activity', 'Something New', 'ThingList'], null],
  ])('%j → %s', (path, kind) => {
    expect(classifyPath(path)).toBe(kind);
  });
});

describe('fields', () => {
  it('parses TikTok dates as UTC', () => {
    expect(parseTikTokDate('2026-03-14 23:41:07')).toBe(Date.UTC(2026, 2, 14, 23, 41, 7));
    expect(parseTikTokDate('2026-03-14T23:41:07Z')).toBe(Date.UTC(2026, 2, 14, 23, 41, 7));
    expect(parseTikTokDate('1773531667')).toBe(1773531667000);
    expect(parseTikTokDate('2026-02-31 10:00:00')).toBeUndefined();
    expect(parseTikTokDate('yesterday')).toBeUndefined();
  });

  it('extracts video ids and creators only when the link names them', () => {
    expect(videoIdFromLink('https://www.tiktokv.com/share/video/7301234567890123456/')).toBe('7301234567890123456');
    expect(creatorFromLink('https://www.tiktokv.com/share/video/7301234567890123456/')).toBeUndefined();
    expect(creatorFromLink('https://www.tiktok.com/@Dev.Joy/video/7301234567890123456')).toBe('dev.joy');
  });
});

describe('parseArchive', () => {
  it('reads the legacy JSON export', () => {
    const r = parseArchive(buildSampleZip({ shape: 'legacy', watchCount: 500 }), 'a.zip');
    const d = generateUserData({ watchCount: 500 });
    expect(r.format).toBe('json');
    expect(r.profileUsername).toBe('sample_user');
    expect(kindCounts(r)).toEqual({
      watch: 500,
      like: d.likes.length,
      search: d.searches.length,
      share: d.shares.length,
      comment: d.comments.length,
      follow: d.following.length,
      post: d.posts.length,
      sound: 1,
    });
  });

  it('reads reposts, effects and room-keyed WatchLiveMap exports', () => {
    const json = {
      'Your Activity': {
        Reposts: { RepostList: [{ Date: '2026-03-01 12:00:00', Link: 'https://www.tiktok.com/@creator/video/730111222/' }] },
        'Favorite Effects': { FavoriteEffectsList: [{ Date: '2026-03-02 15:00:00', EffectLink: 'https://www.tiktok.com/sticker/999' }] },
      },
      'TikTok Live': {
        'Watch Live History': {
          WatchLiveMap: {
            '7399990001': { WatchTime: '2026-03-03 21:30:00', Link: 'https://www.tiktok.com/@streamer/live' },
            '7399990002': { WatchTime: '2026-03-04 22:15:00', Link: 'https://www.tiktok.com/@streamer2/live' },
          },
        },
      },
    };
    const r = parseArchive(strToU8(JSON.stringify(json)), 'user_data.json');
    expect(kindCounts(r)).toEqual({ repost: 1, effect: 1, live: 2 });
    expect(r.events.find((e) => e.kind === 'repost')?.creator).toBe('creator');
  });

  it('reads the current export shape to the same result', () => {
    const legacy = parseArchive(buildSampleZip({ shape: 'legacy', watchCount: 500 }), 'a.zip');
    const current = parseArchive(buildSampleZip({ shape: 'current', watchCount: 500 }), 'b.zip');
    expect(kindCounts(current)).toEqual(kindCounts(legacy));
  });

  it('never reads direct messages or login history', () => {
    for (const bytes of [buildSampleZip({ shape: 'legacy' }), buildSampleZip({ shape: 'current' }), buildTxtZip()]) {
      const r = parseArchive(bytes, 'x.zip');
      expect(JSON.stringify(r)).not.toMatch(/SECRET/);
      expect(r.skipped.filter((s) => s.reason === 'sensitive').length).toBeGreaterThanOrEqual(2);
    }
  });

  it('reads the TXT export', () => {
    const r = parseArchive(buildTxtZip({ watchCount: 300 }), 'txt.zip');
    expect(r.format).toBe('txt');
    expect(kindCounts(r).watch).toBe(300);
    expect(kindCounts(r).search).toBe(220);
  });

  it('accepts a bare JSON file', () => {
    const r = parseArchive(strToU8(JSON.stringify(buildUserDataJson({ watchCount: 50 }))), 'user_data.json');
    expect(kindCounts(r).watch).toBe(50);
  });

  it('counts malformed records instead of dropping them silently', () => {
    const json = {
      Activity: {
        'Video Browsing History': {
          VideoList: [
            { Date: '2026-01-01 10:00:00', Link: 'https://www.tiktokv.com/share/video/1234567/' },
            { Date: 'not a date', Link: 'x' },
            { Link: 'https://www.tiktokv.com/share/video/1234567/' },
            'garbage',
          ],
        },
      },
    };
    const r = parseArchive(strToU8(JSON.stringify(json)), 'u.json');
    expect(r.sources[0]).toMatchObject({
      accepted: 1,
      rejected: 3,
      rejectReasons: { 'invalid-date': 1, 'missing-date': 1, 'not-an-object': 1 },
    });
  });

  it('drops non-http links but keeps the record', () => {
    const json = { Activity: { 'Like List': { ItemFavoriteList: [{ Date: '2026-01-01 10:00:00', Link: 'javascript:alert(1)' }] } } };
    const r = parseArchive(strToU8(JSON.stringify(json)), 'u.json');
    expect(r.events).toHaveLength(1);
    expect(r.events[0]!.link).toBeUndefined();
  });

  it('prefers JSON over TXT when both exist', () => {
    const json = strToU8(JSON.stringify(buildUserDataJson({ watchCount: 10 })));
    const zip = zipSync({ 'user_data.json': json, 'Activity/Browsing History.txt': strToU8('Date: 2026-01-01 00:00:00\nLink: https://x.com/video/1234567') });
    const r = parseArchive(zip, 'z.zip');
    expect(kindCounts(r).watch).toBe(10);
    expect(r.skipped.some((s) => s.reason === 'duplicate-format')).toBe(true);
  });

  it('rejects non-zips, empty archives and unsafe paths', () => {
    expect(() => parseArchive(strToU8('hello'), 'x.zip')).toThrowError(ArchiveError);
    expect(() => parseArchive(zipSync({ 'readme.md': strToU8('hi') }), 'x.zip')).toThrowError(/couldn’t find any activity/);
    expect(isUnsafeEntryName('../../etc/passwd')).toBe(true);
    expect(isUnsafeEntryName('/abs/path.json')).toBe(true);
    expect(isUnsafeEntryName('TikTok/user_data.json')).toBe(false);
  });

  it('warns when the export is missing key sections', () => {
    const json = { Activity: { 'Search History': { SearchList: [{ Date: '2026-01-01 10:00:00', SearchTerm: 'x' }] } } };
    const r = parseArchive(strToU8(JSON.stringify(json)), 'u.json');
    expect(r.warnings).toEqual(['no-watch-history', 'no-likes']);
  });

  it('keeps going when one of several JSON files is broken', () => {
    const zip = zipSync({ 'a/user_data.json': strToU8(JSON.stringify(buildUserDataJson({ watchCount: 5 }))), 'b/extra.json': strToU8('{oops') });
    const r = parseArchive(zip, 'x.zip');
    expect(kindCounts(r).watch).toBe(5);
    expect(r.skipped).toContainEqual({ file: 'b/extra.json', reason: 'unreadable' });
  });

  it('rejects invalid JSON with a clear error', () => {
    const zip = zipSync({ 'user_data.json': strToU8('{"Activity": ') });
    expect(() => parseArchive(zip, 'x.zip')).toThrowError(expect.objectContaining({ code: 'bad-json' }));
  });
});
