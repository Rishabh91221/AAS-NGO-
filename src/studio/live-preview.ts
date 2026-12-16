// Live studio preview. Renders UNSAVED studio blocks through the same code path as the public
// site: the same block renderer, the same page frame (cmsFrame) and the same layout shell.
// Nothing is written to the database. The response is marked no-store and noindex.
import type { Env } from '../types';
import { layout } from '../site/layout';
import { cmsFrame } from '../site/pages';
import { copyOf, loadPublishedConfig } from '../site/config';
import { renderPageBlocks } from './render';
import type { Block, Template } from './blocks';
import { listVariants, mediaSrcSet } from '../media/variants';

export type PreviewLang = 'en' | 'hi';
export type PreviewViewport = 'desktop' | 'tablet' | 'mobile';

export interface LivePreviewInput {
  lang: PreviewLang;
  title: string;
  slug: string;
  template: Template;
  blocks: Block[];
  hero?: { id: string; alt: string };
}

export const LIVE_PREVIEW_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  'Pragma': 'no-cache',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
};

export async function renderLivePreview(env: Env, input: LivePreviewInput): Promise<string> {
  const t = await loadPublishedConfig(env).then((cfg) => copyOf(cfg, input.lang));
  const content = await renderPageBlocks(env.DB, input.blocks, t, input.lang);
  const title = input.title.trim() || 'Untitled';
  const hero = input.hero
    ? {
        ...input.hero,
        srcSet: mediaSrcSet({ PUBLIC_BASE_URL: '' }, input.hero.id, await listVariants(env.DB, input.hero.id)),
      }
    : undefined;
  return layout({
    env,
    lang: input.lang,
    title: `[Preview] ${title}`,
    description: 'Unpublished draft preview. Not for public indexing.',
    path: `/${input.slug}`,
    body: cmsFrame(title, input.template, content, hero),
    extraHead: '<meta name="robots" content="noindex,nofollow,noarchive">',
  });
}
