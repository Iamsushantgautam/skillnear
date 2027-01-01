import mongoose from 'mongoose';

const TARGET_DB_NAME = () => String(process.env.MONGODB_DB_NAME || 'SkillNear-DB').trim();

const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('Error: MONGODB_URI environment variable is not configured.');
    process.exit(1);
  }

  const dbName = TARGET_DB_NAME();

  try {
    const conn = await mongoose.connect(uri, {
      dbName,
      maxPoolSize: 20,
      serverSelectionTimeoutMS: 10000,
    });
    console.log(`MongoDB Connected: ${conn.connection.host} (database: ${conn.connection.name})`);
    return conn;
  } catch (error) {
    console.error(`Error connecting to MongoDB: ${error.message}`);
    process.exit(1);
  }
};

export default connectDB;
