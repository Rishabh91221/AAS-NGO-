// Unit tests for translation status messages. Written as source; run in the testing stage.
import { describe, expect, it } from 'vitest';
import { translationStatus } from './translation';

const en = { lang: 'en', title: 'Impact', draft_body: 'Our work.', published_at: 100, archived_at: null };

describe('translationStatus', () => {
  it('warns when there is no linked version', () => {
    expect(translationStatus(en, null).state).toBe('none');
  });
  it('warns when the linked version is empty', () => {
    expect(translationStatus(en, { lang: 'hi', title: '', draft_body: 'x' }).state).toBe('empty');
  });
  it('warns when the linked version still has the source text', () => {
    expect(translationStatus(en, { lang: 'hi', title: 'Impact', draft_body: 'Our work.' }).state).toBe('unchanged');
  });
  it('warns when the source is public but the linked version is not', () => {
    expect(translationStatus(en, { lang: 'hi', title: 'प्रभाव', draft_body: 'हमारा काम।' }).state).toBe('unpublished');
  });
  it('reports a ready pair', () => {
    expect(translationStatus(en, { lang: 'hi', title: 'प्रभाव', draft_body: 'हमारा काम।', published_at: 90, archived_at: null }).state).toBe('ready');
  });
});
