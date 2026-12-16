import { IModuleAsyncOptions } from '@chantam/service.common-lib/modules';
import { DynamicModule, Module } from '@nestjs/common';
import { IObjectStorage } from '../contracts';
import { createS3Client } from './s3-client';
import {
  IS3Client,
  IStorageModuleOptions,
  IStorageOptions,
} from './storage-options';
import { StorageService } from './storage.service';

@Module({})
export class StorageModule {
  public static forRootAsync(
    options: IModuleAsyncOptions<IStorageModuleOptions>,
  ): DynamicModule {
    return {
      global: true,
      module: StorageModule,
      imports: options.imports ?? [],
      providers: [
        {
          provide: IStorageOptions,
          inject: options.inject,
          useFactory: options.useFactory,
        },
        {
          provide: IS3Client,
          inject: [IStorageOptions],
          useFactory: (config: IStorageModuleOptions) => createS3Client(config),
        },
        { provide: IObjectStorage, useClass: StorageService },
      ],
      exports: [IObjectStorage],
    };
  }
}
