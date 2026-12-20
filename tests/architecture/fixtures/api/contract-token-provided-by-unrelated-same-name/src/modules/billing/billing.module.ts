import { Module } from '@nestjs/common';
import { InvoiceDirectory } from './entry-points/contracts/invoice-directory.js';

const PROJECT_DIRECTORY = Symbol('PROJECT_DIRECTORY');

@Module({ providers: [{ provide: PROJECT_DIRECTORY, useClass: InvoiceDirectory }] })
export class BillingModule {}
