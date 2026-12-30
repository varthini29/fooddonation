const cloudinary = require('cloudinary').v2;
const fs = require('fs');
const env = require('../config/env');

const hasCloudinary = Boolean(
  env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret
);

if (hasCloudinary) {
  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
  });
}

/**
 * Stores an uploaded image in Cloudinary when credentials are configured,
 * otherwise keeps it safely in local /uploads storage.
 */
async function storeFoodImage(file) {
  if (!file) return null;

  if (hasCloudinary) {
    try {
      const result = await cloudinary.uploader.upload(file.path, {
        folder: 'foodshare/donations',
        resource_type: 'image',
        transformation: [{ width: 1200, crop: 'limit', quality: 'auto' }],
      });
      // Remove local temp file after successful Cloudinary upload
      fs.unlink(file.path, () => {});
      return { url: result.secure_url, provider: 'cloudinary' };
    } catch (err) {
      console.warn('[Storage] Cloudinary upload failed, falling back to local disk:', err.message);
    }
  }

  return {
    url: `/uploads/${file.filename}`,
    provider: 'local',
  };
}

module.exports = { storeFoodImage, hasCloudinary };
