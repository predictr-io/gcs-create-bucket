import { Storage, Bucket } from '@google-cloud/storage';
import * as core from '@actions/core';

export interface BucketConfig {
  bucketName: string;
  location: string;
  skipIfExists: boolean;
  storageClass: 'STANDARD' | 'NEARLINE' | 'COLDLINE' | 'ARCHIVE';
  versioning: boolean;
  uniformBucketLevelAccess: boolean;
  publicAccessPrevention: 'enforced' | 'inherited';
  labels?: string; // JSON string
}

export interface BucketResult {
  success: boolean;
  bucketName?: string;
  bucketUrl?: string;
  created?: boolean;
  error?: string;
}

/**
 * Parse labels from JSON string
 */
export function parseLabels(labelsJson: string): Record<string, string> {
  try {
    const parsed = JSON.parse(labelsJson);
    const labels: Record<string, string> = {};

    for (const [key, value] of Object.entries(parsed)) {
      // GCS labels must be lowercase
      const normalizedKey = key.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
      labels[normalizedKey] = String(value).toLowerCase();
    }

    return labels;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to parse labels: ${errorMessage}`);
  }
}

/**
 * Validate bucket name according to GCS naming rules
 */
export function validateBucketName(bucketName: string): void {
  // Bucket name must not be empty
  if (!bucketName || bucketName.trim().length === 0) {
    throw new Error('Bucket name cannot be empty');
  }

  // Length: 3-63 characters (or 3-222 for domain-named buckets)
  if (bucketName.length < 3 || bucketName.length > 222) {
    throw new Error(`Bucket name must be between 3 and 222 characters (got ${bucketName.length})`);
  }

  // Must start and end with lowercase letter or number
  if (!/^[a-z0-9]/.test(bucketName) || !/[a-z0-9]$/.test(bucketName)) {
    throw new Error(
      `Bucket name "${bucketName}" must start and end with a lowercase letter or number`
    );
  }

  // Valid characters: lowercase letters, numbers, hyphens, underscores, dots
  const validPattern = /^[a-z0-9._-]+$/;
  if (!validPattern.test(bucketName)) {
    throw new Error(
      `Bucket name "${bucketName}" contains invalid characters. Only lowercase letters, numbers, hyphens, underscores, and dots are allowed.`
    );
  }

  // Must not be formatted as an IP address
  if (/^\d+\.\d+\.\d+\.\d+$/.test(bucketName)) {
    throw new Error(`Bucket name "${bucketName}" must not be formatted as an IP address`);
  }

  // Must not contain 'google' or close misspellings
  if (/google/i.test(bucketName)) {
    throw new Error(`Bucket name "${bucketName}" must not contain 'google'`);
  }

  // Must not start with 'goog'
  if (bucketName.startsWith('goog')) {
    throw new Error(`Bucket name "${bucketName}" must not start with 'goog'`);
  }
}

/**
 * Validate storage class
 */
export function validateStorageClass(storageClass: string): void {
  const validClasses = ['STANDARD', 'NEARLINE', 'COLDLINE', 'ARCHIVE'];
  if (!validClasses.includes(storageClass)) {
    throw new Error(
      `Invalid storage-class: "${storageClass}". Must be one of: ${validClasses.join(', ')}.`
    );
  }
}

/**
 * Validate public access prevention
 */
export function validatePublicAccessPrevention(prevention: string): void {
  if (prevention !== 'enforced' && prevention !== 'inherited') {
    throw new Error(
      `Invalid public-access-prevention: "${prevention}". Must be "enforced" or "inherited".`
    );
  }
}

/**
 * Check if bucket already exists
 */
export async function checkBucketExists(
  storage: Storage,
  bucketName: string
): Promise<boolean> {
  try {
    const bucket = storage.bucket(bucketName);
    const [exists] = await bucket.exists();
    return exists;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    core.warning(`Failed to check if bucket exists: ${errorMessage}`);
    return false;
  }
}

/**
 * Get bucket URL
 */
export function getBucketUrl(bucketName: string): string {
  return `gs://${bucketName}`;
}

/**
 * Create a GCS bucket
 */
export async function createBucket(
  storage: Storage,
  config: BucketConfig
): Promise<BucketResult> {
  try {
    // Validate inputs
    validateBucketName(config.bucketName);
    validateStorageClass(config.storageClass);
    validatePublicAccessPrevention(config.publicAccessPrevention);

    core.info(`Bucket name: ${config.bucketName}`);
    core.info(`Location: ${config.location}`);
    core.info(`Storage class: ${config.storageClass}`);

    // Check if bucket already exists
    const exists = await checkBucketExists(storage, config.bucketName);

    if (exists) {
      if (config.skipIfExists) {
        core.info(`✓ Bucket already exists: ${config.bucketName}`);
        core.info('Skip-if-exists is enabled, treating as success');

        const bucketUrl = getBucketUrl(config.bucketName);

        return {
          success: true,
          bucketName: config.bucketName,
          bucketUrl,
          created: false
        };
      } else {
        throw new Error(
          `Bucket "${config.bucketName}" already exists. Set skip-if-exists=true to succeed when bucket exists.`
        );
      }
    }

    core.info('Creating new bucket...');

    // Build bucket configuration
    const bucketConfig: Record<string, unknown> = {
      location: config.location,
      storageClass: config.storageClass
    };

    // Add IAM configuration for uniform bucket-level access
    if (config.uniformBucketLevelAccess) {
      bucketConfig.iamConfiguration = {
        uniformBucketLevelAccess: {
          enabled: true
        }
      };
    }

    // Add public access prevention
    bucketConfig.iamConfiguration = {
      ...(bucketConfig.iamConfiguration as Record<string, unknown> || {}),
      publicAccessPrevention: config.publicAccessPrevention
    };

    // Add labels if provided
    if (config.labels) {
      const labels = parseLabels(config.labels);
      bucketConfig.labels = labels;
      core.info(`Labels: ${Object.keys(labels).length} label(s)`);
    }

    // Create bucket
    const [bucket] = await storage.createBucket(config.bucketName, bucketConfig);
    core.info('✓ Bucket created successfully');

    // Enable versioning if requested
    if (config.versioning) {
      core.info('Enabling versioning...');
      await bucket.setMetadata({
        versioning: {
          enabled: true
        }
      });
      core.info('✓ Versioning enabled');
    }

    const bucketUrl = getBucketUrl(config.bucketName);
    core.info(`Bucket URL: ${bucketUrl}`);

    return {
      success: true,
      bucketName: config.bucketName,
      bucketUrl,
      created: true
    };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    core.error(`Failed to create bucket: ${errorMessage}`);
    return {
      success: false,
      error: errorMessage
    };
  }
}
