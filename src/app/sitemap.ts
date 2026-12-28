import { MetadataRoute } from 'next';
import { createClient } from '@supabase/supabase-js';
import { Database } from '@/types/database';
import { loadDesignManholeTagData } from '@/lib/design-manhole-tags';
import { buildTagChips, tagHref } from '@/lib/design-manhole-tag-data';

const baseUrl = (
  process.env.NEXT_PUBLIC_SITE_URL ||
  process.env.NEXT_PUBLIC_APP_URL ||
  'https://pokefuta.com'
).replace(/\/$/, '');

export const revalidate = 86400;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = new Date();

  // Public pages suitable for search indexing.
  const staticPages: MetadataRoute.Sitemap = [
    {
      url: baseUrl,
      lastModified,
      changeFrequency: 'daily',
      priority: 1.0,
    },
    {
      url: `${baseUrl}/about`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/badges`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/ranking`,
      lastModified,
      changeFrequency: 'daily',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/ranking/likes`,
      lastModified,
      changeFrequency: 'daily',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/nearby`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.6,
    },
    {
      url: `${baseUrl}/design-manholes`,
      lastModified,
      changeFrequency: 'daily',
      priority: 0.8,
    },
    {
      url: `${baseUrl}/features/10k-map`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.5,
    },
    {
      url: `${baseUrl}/help`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/help/bulk-upload`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/help/bulk-upload-trouble`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/help/iphone-photos`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${baseUrl}/help/android-photos`,
      lastModified,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      // 検索資産ではないが、投稿の削除根拠になる文書なのでリンク先として安定させる。
      url: `${baseUrl}/terms`,
      lastModified,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
    {
      url: `${baseUrl}/privacy`,
      lastModified,
      changeFrequency: 'yearly',
      priority: 0.3,
    },
  ];

  let dynamicPages: MetadataRoute.Sitemap = [];

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey && !supabaseUrl.includes('dummy')) {
      const supabase = createClient<Database>(supabaseUrl, supabaseKey);

      const { data: manholes, error } = await supabase
        .from('manhole')
        .select('id, created_at')
        .eq('is_active', true)
        .order('id', { ascending: true });

      if (error) {
        throw error;
      }

      if (manholes && manholes.length > 0) {
        dynamicPages = manholes.map((manhole: { id: number; created_at: string }) => ({
          url: `${baseUrl}/manhole/${manhole.id}`,
          lastModified: new Date(manhole.created_at),
          changeFrequency: 'weekly' as const,
          priority: 0.8,
        }));
      }
    }
  } catch (error) {
    console.error('Error fetching manholes for sitemap:', error);
  }

  let designManholePages: MetadataRoute.Sitemap = [];
  let designManholeTagPages: MetadataRoute.Sitemap = [];

  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    if (supabaseUrl && supabaseKey && !supabaseUrl.includes('dummy')) {
      const supabase = createClient<Database>(supabaseUrl, supabaseKey);

      const { data: designManholes, error } = await supabase
        .from('design_manhole')
        .select('id, updated_at')
        .eq('status', 'published')
        .order('created_at', { ascending: true });

      if (error) {
        throw error;
      }

      if (designManholes && designManholes.length > 0) {
        designManholePages = designManholes.map((dm: { id: string; updated_at: string }) => ({
          url: `${baseUrl}/design-manholes/${dm.id}`,
          lastModified: new Date(dm.updated_at),
          changeFrequency: 'monthly' as const,
          priority: 0.7,
        }));

        // タグのページ（/design-manholes/tags/<slug>）。公開中の写真が1枚以上あるタグだけ
        const chips = buildTagChips(
          await loadDesignManholeTagData(),
          designManholes.map((dm: { id: string }) => dm.id),
        );
        designManholeTagPages = chips.map((chip) => ({
          url: `${baseUrl}${tagHref(chip.group.slug)}`,
          lastModified,
          changeFrequency: 'daily' as const,
          priority: 0.7,
        }));
      }
    }
  } catch (error) {
    console.error('Error fetching design manholes for sitemap:', error);
  }

  return [...staticPages, ...dynamicPages, ...designManholeTagPages, ...designManholePages];
}
