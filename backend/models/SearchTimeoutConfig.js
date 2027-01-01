import mongoose from 'mongoose';

const searchTimeoutConfigSchema = new mongoose.Schema(
    {
        _id: {
            type: String,
            default: 'global',
        },
        // Default initial search duration in seconds (3 min)
        defaultSearchDurationSeconds: {
            type: Number,
            default: 180,
            min: 30,
            max: 3600,
        },
        // Additional search duration granted on each extension (2 min)
        extensionDurationSeconds: {
            type: Number,
            default: 120,
            min: 30,
            max: 1800,
        },
        // Maximum number of extensions allowed per booking
        maxExtensions: {
            type: Number,
            default: 2,
            min: 0,
            max: 10,
        },
        // Time customer has to choose Extend Search / Cancel Booking when paused (1 min)
        customerDecisionTimeoutSeconds: {
            type: Number,
            default: 60,
            min: 15,
            max: 600,
        },
        updatedBy: {
            type: mongoose.Schema.Types.ObjectId,
            ref: 'User',
            default: null,
        },
    },
    {
        collection: 'search_timeout_configs',
        timestamps: true,
    }
);

const SearchTimeoutConfig =
    mongoose.models.SearchTimeoutConfig ||
    mongoose.model('SearchTimeoutConfig', searchTimeoutConfigSchema);

export default SearchTimeoutConfig;
