import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { env } from './config/env.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { originGuard } from './middleware/originGuard.js';
import adminRoutes from './routes/admin/index.js';
import attendeeRoutes from './routes/attendee/index.js';
import clubRoutes from './routes/club/index.js';
import guestRoutes from './routes/guest/index.js';
import publicRoutes from './routes/public/index.js';
import vendorRoutes from './routes/vendor/index.js';

export function createApp() {
  const app = express();
  if (env.trustProxy) {
    app.set('trust proxy', 1);
  }

  app.use(helmet());
  app.use(
    cors({
      origin: env.clientOrigin,
      credentials: true,
    })
  );
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  app.use(originGuard);

  // Routes split by user type
  app.use('/api', publicRoutes);
  app.use('/api/attendee', attendeeRoutes);
  app.use('/api/club', clubRoutes);
  app.use('/api/vendor', vendorRoutes);
  app.use('/api/guest', guestRoutes);
  app.use('/api/admin', adminRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
