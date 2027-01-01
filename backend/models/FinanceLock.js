import mongoose from 'mongoose';

/**
 * Lightweight per-provider serializability lock document used inside MongoDB
 * transactions to prevent concurrent online offsets, settlements, or withdrawals
 * from racing on the same provider balance.
 */
const financeLockSchema = new mongoose.Schema(
    {
        _id: { type: String, required: true },
        seq: { type: Number, default: 0 },
        updatedAt: { type: Date, default: Date.now },
    },
    {
        collection: 'finance_locks',
        versionKey: false,
    }
);

const FinanceLock =
    mongoose.models.FinanceLock || mongoose.model('FinanceLock', financeLockSchema);
export default FinanceLock;
