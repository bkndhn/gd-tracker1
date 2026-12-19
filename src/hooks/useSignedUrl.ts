import { useState, useEffect } from 'react';
import { parseStorageUrl } from '@/utils/storageUtils';
import { privateFileUrl } from '@/utils/privateFiles';

/**
 * Hook to load a private storage file for display in this tab only.
 * No shareable link is created. For non-storage URLs, returns the original URL.
 */
export function useSignedUrl(url: string | null | undefined): string {
  const [signedUrl, setSignedUrl] = useState<string>(() => (url && !parseStorageUrl(url) ? url : ''));

  useEffect(() => {
    if (!url) { setSignedUrl(''); return; }
    
    const parsed = parseStorageUrl(url);
    if (!parsed) { setSignedUrl(url); return; }

    let cancelled = false;
    setSignedUrl('');
    privateFileUrl(parsed.bucket, parsed.path)
      .then((local) => { if (!cancelled) setSignedUrl(local); })
      .catch(() => { if (!cancelled) setSignedUrl(''); });

    return () => { cancelled = true; };
  }, [url]);

  return signedUrl;
}

/**
 * Hook to load multiple private images for display in this tab only.
 */
export function useSignedImageUrls(
  images: Array<{ id: string; image_url: string; image_name?: string }> | undefined
): Array<{ id: string; image_url: string; image_name?: string }> {
  const [resolved, setResolved] = useState(images || []);

  useEffect(() => {
    if (!images || images.length === 0) { setResolved([]); return; }

    // Group by bucket for batch signing
    const BUCKET_NAMES = ['gd-entry-images', 'gd-voice-notes', 'gd-images'];
    let cancelled = false;

    const resolve = async () => {
      const results = [...images];
      const bucketGroups: Record<string, { imgIdx: number; path: string }[]> = {};

      images.forEach((img, idx) => {
        for (const bucket of BUCKET_NAMES) {
          const publicPattern = `/storage/v1/object/public/${bucket}/`;
          const pubIdx = img.image_url.indexOf(publicPattern);
          if (pubIdx !== -1) {
            if (!bucketGroups[bucket]) bucketGroups[bucket] = [];
            bucketGroups[bucket].push({ imgIdx: idx, path: img.image_url.substring(pubIdx + publicPattern.length) });
            return;
          }
          // Also handle signed URL pattern
          const signPattern = `/storage/v1/object/sign/${bucket}/`;
          const signIdx = img.image_url.indexOf(signPattern);
          if (signIdx !== -1) {
            if (!bucketGroups[bucket]) bucketGroups[bucket] = [];
            const pathWithQuery = img.image_url.substring(signIdx + signPattern.length);
            bucketGroups[bucket].push({ imgIdx: idx, path: pathWithQuery.split('?')[0] });
            return;
          }
        }
      });

      await Promise.all(
        Object.entries(bucketGroups).map(async ([bucket, items]) => {
          await Promise.all(items.map(async (item) => {
            const local = await privateFileUrl(bucket, item.path).catch(() => '');
            results[item.imgIdx] = { ...results[item.imgIdx], image_url: local };
          }));
        })
      );

      if (!cancelled) setResolved(results);
    };

    resolve();
    return () => { cancelled = true; };
  }, [images]);

  return resolved;
}
