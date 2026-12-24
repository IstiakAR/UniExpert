// S3 client for Neon Object Storage.
//
// Neon is S3-compatible but path-style only, SigV4 only, and (per its docs)
// recent AWS SDKs embed an empty-body checksum in presigned PUT URLs unless
// checksum calculation is set to WHEN_REQUIRED. All four settings below are
// required for browser uploads to work.
import { S3Client } from '@aws-sdk/client-s3'
import { config } from '../config.js'

let defaultClient = null
let testClient = null

// Tests inject an S3Client whose `send` is stubbed; presigned URLs are still
// signed locally with the real SDK. Production never sets this.
export function setS3ClientForTests(client) {
  testClient = client || null
}

export function resetS3Client() {
  testClient = null
  defaultClient = null
}

export function mediaStorageConfigured() {
  return Boolean(testClient) || config.media.configured
}

export function getS3Client() {
  if (testClient) return testClient
  if (!config.media.configured) return null
  if (!defaultClient) {
    defaultClient = new S3Client({
      region: config.media.region,
      endpoint: config.media.endpoint,
      forcePathStyle: true, // Neon Object Storage does not support virtual-hosted buckets.
      credentials: {
        accessKeyId: config.media.accessKeyId,
        secretAccessKey: config.media.secretAccessKey,
      },
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    })
  }
  return defaultClient
}

export function getBucket() {
  return config.media.bucket || (testClient ? 'media-bucket' : '')
}
