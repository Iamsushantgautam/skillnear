import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const addressEntrySchema = new mongoose.Schema(
    {
        street: { type: String, default: '' },
        floor: { type: String, default: '' },
        landmark: { type: String, default: '' },
        locality: { type: String, default: '' },
        city: { type: String, default: '' },
        state: { type: String, default: '' },
        pincode: { type: String, default: '' },
        country: { type: String, default: 'India' },
        label: { type: String, default: 'Home' },
        receiverName: { type: String, default: '' },
        receiverPhone: { type: String, default: '' },
        instructions: { type: String, default: '' },
        lat: { type: Number, default: null },
        lng: { type: Number, default: null },
        isDefault: { type: Boolean, default: false },
        timestamp: { type: Date, default: Date.now },
    },
    { _id: true }
);

const loginSessionSchema = new mongoose.Schema(
    {
        sessionId: { type: String, required: true, index: true },
        refreshTokenHash: { type: String, select: false, default: '' },
        refreshExpiresAt: { type: Date, default: null },
        revokedAt: { type: Date, default: null },
        revokedReason: { type: String, default: '' },
        deviceName: { type: String, default: 'Unknown device' },
        browser: { type: String, default: '' },
        os: { type: String, default: '' },
        deviceType: { type: String, enum: ['mobile', 'tablet', 'desktop'], default: 'desktop' },
        loggedInAt: { type: Date, default: Date.now },
        lastActiveAt: { type: Date, default: Date.now },
    },
    { _id: true }
);

const userSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },
        fullName: {
            type: String,
            trim: true,
        },
        username: {
            type: String,
            unique: true,
            sparse: true,
            trim: true,
        },
        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },
        password: {
            type: String,
            required: true,
        },
        passwordChangedAt: {
            type: Date,
            default: null,
        },
        role: {
            type: String,
            enum: ['customer', 'provider', 'admin'],
            default: 'customer',
        },
        activeMode: {
            type: String,
            enum: ['customer', 'provider'],
            default: 'customer',
        },
        isEmailVerified: {
            type: Boolean,
            default: false,
        },
        isActive: {
            type: Boolean,
            default: true,
        },
        isBanned: {
            type: Boolean,
            default: false,
        },
        shopCreateLockAt: {
            type: Date,
            default: null,
        },
        phone: {
            type: String,
            trim: true,
        },
        address: {
            street: String,
            locality: String,
            city: String,
            state: String,
            zipCode: String,
            pincode: String,
            country: String,
        },
        addresses: [addressEntrySchema],
        geoCoordinates: {
            type: {
                type: String,
                enum: ['Point'],
                default: 'Point',
            },
            coordinates: {
                type: [Number],
                default: [0, 0],
            },
        },
        locationHistory: [
            {
                latitude: Number,
                longitude: Number,
                address: String,
                city: String,
                state: String,
                pincode: String,
                timestamp: { type: Date, default: Date.now },
            },
        ],
        addressHistory: [addressEntrySchema],
        loginSessions: [loginSessionSchema],
        profileVersion: {
            type: Number,
            default: 1,
            min: 1,
        },
        avatar: {
            type: String,
            default: '',
        },
        profileImage: {
            type: String,
            default: '',
        },
        otp: {
            type: String,
            select: false,
        },
        otpExpiry: {
            type: Date,
            select: false,
        },
        otpAttempts: {
            type: Number,
            default: 0,
            select: false,
        },
        otpLastSentAt: {
            type: Date,
            select: false,
        },
        pendingEmail: {
            type: String,
            lowercase: true,
            trim: true,
            default: '',
        },
        pendingEmailOtpHash: {
            type: String,
            select: false,
        },
        pendingEmailOtpExpiry: {
            type: Date,
            select: false,
        },
        pendingEmailOtpAttempts: {
            type: Number,
            default: 0,
            select: false,
        },
        pendingEmailOtpLastSentAt: {
            type: Date,
            select: false,
        },
        serviceStartOtpHash: {
            type: String,
            select: false,
        },
        serviceStartOtpEncrypted: {
            type: String,
            select: false,
        },
        // Canonical provider profile (synced with legacy providerDetails for UI compatibility)
        providerDetails: {
            isApproved: {
                type: Boolean,
                default: false,
            },
            verificationStatus: {
                type: String,
                enum: ['unsubmitted', 'pending', 'verified', 'rejected'],
                default: 'unsubmitted',
            },
            providerType: {
                type: String,
                enum: ['Shop', 'Services'],
            },
            title: String,
            about: String,
            experienceYears: Number,
            availability: {
                type: Boolean,
                default: true,
            },
            enabledBookingModes: {
                type: [String],
                enum: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
                default: ['FIXED_PRICE', 'HOURLY_PROVIDER'],
            },
            profileVisible: {
                type: Boolean,
                default: true,
            },
            skills: [String],
            qualifications: [String],
            approvedProfessionIds: {
                type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
                default: [],
            },
            pendingProfessionIds: {
                type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'ProviderProfession' }],
                default: [],
            },
            approvedSkills: {
                type: [String],
                default: [],
            },
            pendingSkills: {
                type: [String],
                default: [],
            },
            professionReviewStatus: {
                type: String,
                enum: ['none', 'pending', 'approved', 'rejected', 'needs_review'],
                default: 'none',
            },
            professionReviewNote: {
                type: String,
                default: '',
                trim: true,
            },
            supportedPincodes: [String],
            serviceLocations: [
                {
                    localityId: { type: String, trim: true },
                    state: { type: String, trim: true, default: 'Uttar Pradesh' },
                    city: { type: String, trim: true, default: 'Lucknow' },
                    pincode: { type: String, trim: true },
                    localityName: { type: String, trim: true },
                    radiusKm: { type: Number, default: 5, min: 1, max: 30 },
                    coordinates: {
                        type: {
                            type: String,
                            enum: ['Point'],
                            default: 'Point',
                        },
                        coordinates: {
                            type: [Number],
                            default: [0, 0],
                        },
                    },
                },
            ],
            weeklySchedule: [
                {
                    dayOfWeek: { type: Number, min: 0, max: 6 },
                    isAvailable: { type: Boolean, default: true },
                    startHour: { type: String, default: '09:00' },
                    endHour: { type: String, default: '19:00' },
                },
            ],
            categoryConsultations: [
                {
                    categoryId: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: 'Category',
                    },
                    categorySlug: { type: String, trim: true, lowercase: true },
                    categoryName: { type: String, trim: true },
                    professionId: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: 'ProviderProfession',
                    },
                    professionName: { type: String, default: '', trim: true },
                    enabled: { type: Boolean, default: true },
                    feeInPaise: { type: Number, default: 0, min: 0 },
                    description: { type: String, default: '', trim: true },
                },
            ],
            serviceAreas: [String],
            shopName: String,
            ownerName: String,
            location: String,
            images: [String],
            serviceName: String,
            serviceProviderName: String,
            liveLocation: String,
            shopDetails: String,
            shopAddress: String,
            selectedCategories: [String],
            selectedCategoryIds: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Category',
                },
            ],
            selectedServices: [
                {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: 'Service',
                },
            ],
            selectedOptions: [
                {
                    service: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: 'Service',
                    },
                    subServiceId: String,
                    variantId: String,
                    variantName: String,
                },
            ],
            categoryRequests: [
                {
                    categoryId: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: 'Category',
                    },
                    categorySlug: { type: String, required: true, trim: true, lowercase: true },
                    categoryName: { type: String, default: '', trim: true },
                    selectedServices: [
                        {
                            type: mongoose.Schema.Types.ObjectId,
                            ref: 'Service',
                        },
                    ],
                    selectedOptions: [
                        {
                            service: {
                                type: mongoose.Schema.Types.ObjectId,
                                ref: 'Service',
                            },
                            subServiceId: String,
                            variantId: String,
                            variantName: String,
                        },
                    ],
                    categoryConsultations: {
                        type: [
                            {
                                categoryId: {
                                    type: mongoose.Schema.Types.ObjectId,
                                    ref: 'Category',
                                },
                                categorySlug: { type: String, trim: true, lowercase: true },
                                categoryName: { type: String, trim: true },
                                professionId: {
                                    type: mongoose.Schema.Types.ObjectId,
                                    ref: 'ProviderProfession',
                                },
                                professionName: { type: String, default: '', trim: true },
                                enabled: { type: Boolean, default: true },
                                feeInPaise: { type: Number, default: 0, min: 0 },
                                description: { type: String, default: '', trim: true },
                            },
                        ],
                        default: undefined,
                    },
                    status: {
                        type: String,
                        enum: ['pending', 'approved', 'rejected'],
                        default: 'pending',
                    },
                    rejectionReason: { type: String, default: '' },
                    requestedAt: { type: Date, default: Date.now },
                    reviewedAt: Date,
                    reviewedBy: {
                        type: mongoose.Schema.Types.ObjectId,
                        ref: 'User',
                    },
                },
            ],
        },
        providerProfile: {
            type: mongoose.Schema.Types.Mixed,
            default: undefined,
        },
        favorites: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'Service',
            },
        ],
        savedProviders: [
            {
                type: mongoose.Schema.Types.ObjectId,
                ref: 'User',
            },
        ],
    },
    {
        collection: 'users',
        timestamps: true,
    }
);

userSchema.index({ role: 1, 'providerDetails.isApproved': 1, 'providerDetails.availability': 1 });
userSchema.index({ 'providerDetails.selectedCategoryIds': 1 });
userSchema.index({ 'providerDetails.selectedServices': 1 });
userSchema.index({ 'providerDetails.approvedProfessionIds': 1, 'providerDetails.isApproved': 1, 'providerDetails.availability': 1 });
userSchema.index({ 'providerDetails.approvedSkills': 1 });
userSchema.index({ 'providerDetails.enabledBookingModes': 1 });
userSchema.index({ 'providerDetails.supportedPincodes': 1 });
userSchema.index({ geoCoordinates: '2dsphere' });
userSchema.index({ 'address.city': 1, 'address.pincode': 1 });

userSchema.methods.matchPassword = async function (enteredPassword) {
    return await bcrypt.compare(enteredPassword, this.password);
};

userSchema.pre('save', async function () {
    // Keep canonical aliases synchronized
    if (this.name && !this.fullName) this.fullName = this.name;
    if (this.fullName && !this.name) this.name = this.fullName;
    if (this.avatar && !this.profileImage) this.profileImage = this.avatar;
    if (this.profileImage && !this.avatar) this.avatar = this.profileImage;
    if (this.isModified('providerDetails') && this.providerDetails) {
        this.providerProfile = this.providerDetails.toObject
            ? this.providerDetails.toObject()
            : { ...this.providerDetails };
    }

    if (!this.isModified('password')) {
        return;
    }
    const salt = await bcrypt.genSalt(10);
    this.password = await bcrypt.hash(this.password, salt);
});

const User = mongoose.models.User || mongoose.model('User', userSchema);
export default User;
