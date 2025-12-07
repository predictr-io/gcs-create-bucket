import * as core from '@actions/core';
import { Storage } from '@google-cloud/storage';
import {
  createBucket,
  BucketConfig
} from './gcs';

async function run(): Promise<void> {
  try {
    // Get inputs
    const bucketName = core.getInput('bucket-name', { required: true });
    const location = core.getInput('location') || 'US';
    const skipIfExistsStr = core.getInput('skip-if-exists') || 'false';
    const storageClassStr = core.getInput('storage-class') || 'STANDARD';
    const versioningStr = core.getInput('versioning') || 'false';
    const uniformBucketLevelAccessStr = core.getInput('uniform-bucket-level-access') || 'true';
    const publicAccessPreventionStr = core.getInput('public-access-prevention') || 'enforced';
    const labels = core.getInput('labels') || undefined;

    core.info('GCS Create Bucket');
    core.info(`Bucket Name: ${bucketName}`);

    // Early validation: Check bucket name is not empty
    if (!bucketName || bucketName.trim().length === 0) {
      throw new Error('bucket-name cannot be empty');
    }

    // Validate and parse storage class
    const validStorageClasses = ['STANDARD', 'NEARLINE', 'COLDLINE', 'ARCHIVE'];
    if (!validStorageClasses.includes(storageClassStr)) {
      throw new Error(
        `Invalid storage-class: "${storageClassStr}". Must be one of: ${validStorageClasses.join(', ')}.`
      );
    }
    const storageClass = storageClassStr as 'STANDARD' | 'NEARLINE' | 'COLDLINE' | 'ARCHIVE';

    // Validate and parse public access prevention
    if (publicAccessPreventionStr !== 'enforced' && publicAccessPreventionStr !== 'inherited') {
      throw new Error(
        `Invalid public-access-prevention: "${publicAccessPreventionStr}". Must be "enforced" or "inherited".`
      );
    }
    const publicAccessPrevention = publicAccessPreventionStr as 'enforced' | 'inherited';

    // Parse boolean values
    const skipIfExists = skipIfExistsStr.toLowerCase() === 'true';
    const versioning = versioningStr.toLowerCase() === 'true';
    const uniformBucketLevelAccess = uniformBucketLevelAccessStr.toLowerCase() === 'true';

    // Create Storage client (uses GOOGLE_APPLICATION_CREDENTIALS from environment)
    const storage = new Storage();

    // Build configuration
    const config: BucketConfig = {
      bucketName,
      location,
      skipIfExists,
      storageClass,
      versioning,
      uniformBucketLevelAccess,
      publicAccessPrevention,
      labels
    };

    // Create bucket
    const result = await createBucket(storage, config);

    // Handle result
    if (!result.success) {
      throw new Error(result.error || 'Failed to create bucket');
    }

    // Set outputs
    if (result.bucketName) {
      core.setOutput('bucket-name', result.bucketName);
    }

    if (result.bucketUrl) {
      core.setOutput('bucket-url', result.bucketUrl);
    }

    if (result.created !== undefined) {
      core.setOutput('created', String(result.created));
    }

    // Summary
    core.info('');
    core.info('='.repeat(50));
    if (result.created) {
      core.info('Bucket created successfully');
    } else {
      core.info('Bucket already exists (skip-if-exists enabled)');
    }
    if (result.bucketName) {
      core.info(`Bucket Name: ${result.bucketName}`);
    }
    if (result.bucketUrl) {
      core.info(`Bucket URL: ${result.bucketUrl}`);
    }
    core.info('='.repeat(50));

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    core.setFailed(errorMessage);
  }
}

run();
