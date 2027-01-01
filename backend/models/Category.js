import mongoose from 'mongoose';

const categorySchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },
        title: {
            type: String,
            trim: true,
        },
        slug: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true,
        },
        description: {
            type: String,
            default: '',
            trim: true,
        },
        image: {
            type: String,
            default: '',
            trim: true,
        },
        secondaryImage: {
            type: String,
            default: '',
            trim: true,
        },
        icon: {
            type: String,
            default: '',
            trim: true,
        },
        displayOrder: {
            type: Number,
            default: 0,
        },
        supportedLocations: {
            type: [String],
            default: ['Lucknow'],
        },
        isActive: {
            type: Boolean,
            default: true,
        },
    },
    {
        collection: 'categories',
        timestamps: true,
    }
);

categorySchema.index({ isActive: 1, displayOrder: 1, name: 1 });
categorySchema.index({ supportedLocations: 1, isActive: 1 });

categorySchema.pre('save', function () {
    if (this.name && !this.title) this.title = this.name;
    if (this.title && !this.name) this.name = this.title;
});

const Category = mongoose.models.Category || mongoose.model('Category', categorySchema);
export default Category;
