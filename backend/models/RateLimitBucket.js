import mongoose from 'mongoose';

const rateLimitBucketSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true,
            index: true,
        },
        count: {
            type: Number,
            default: 0,
        },
        resetAt: {
            type: Date,
            required: true,
        },
    },
    { versionKey: false }
);

// MongoDB TTL automatically deletes expired buckets across all backend instances
rateLimitBucketSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

const RateLimitBucket =
    mongoose.models.RateLimitBucket || mongoose.model('RateLimitBucket', rateLimitBucketSchema);

export default RateLimitBucket;
