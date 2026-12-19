import { AwsClient } from 'aws4fetch';

import type { R2ObjectWriter } from './r2Export';

/**
 * LITE-21: Cloudflare R2 (S3 uyumlu) icin hafif PutObject istemcisi.
 * aws4fetch istekleri SigV4 ile imzalar; ~5 KB, @aws-sdk/client-s3'e gerek kalmaz.
 */
export function createR2ObjectWriter(input: {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
}): R2ObjectWriter {
  const endpoint = input.endpoint.replace(/\/+$/, '');
  const client = new AwsClient({
    accessKeyId: input.accessKeyId,
    secretAccessKey: input.secretAccessKey,
    service: 's3',
    region: 'auto',
  });

  return {
    async putObject({ bucket, key, body, contentType, contentEncoding, cacheControl }) {
      const encodedKey = key.split('/').map(encodeURIComponent).join('/');
      const headers: Record<string, string> = { 'Content-Type': contentType };
      if (contentEncoding) headers['Content-Encoding'] = contentEncoding;
      if (cacheControl) headers['Cache-Control'] = cacheControl;

      const response = await client.fetch(`${endpoint}/${bucket}/${encodedKey}`, {
        method: 'PUT',
        headers,
        body: body as BodyInit,
      });
      if (!response.ok) {
        const detail = (await response.text().catch(() => '')).slice(0, 300);
        throw new Error(`R2 PutObject ${key} failed: ${response.status} ${detail}`);
      }
    },
  };
}
