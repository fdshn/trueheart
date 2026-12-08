import { Module } from '@nestjs/common';
import { AdminConsentController } from './admin-consent.controller';
import { ConsentPublicController } from './consent-public.controller';
import { MyConsentController } from './my-consent.controller';

@Module({
  controllers: [
    ConsentPublicController,
    MyConsentController,
    AdminConsentController,
  ],
})
export class ConsentControllerModule {}
