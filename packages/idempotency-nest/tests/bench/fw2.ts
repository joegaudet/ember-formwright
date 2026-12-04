// The FW-2 upload app on NestJS 12 and the Express platform, with FileInterceptor (multer).
// `bench/fw2.ts` of the conformance package starts it:
// node packages/idempotency-nest/tests/bench/fw2.ts 0
import { Controller, Module, Post, UploadedFile, UseInterceptors } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FileInterceptor } from '@nestjs/platform-express'
import { MemoryStore } from '@ember-formwright/idempotency'
import { IdempotencyModule } from '../../src/index.ts'
import { FW2_OPTIONS, ready, summary } from '../../../idempotency-conformance/bench/fw2-app.ts'

class UploadController {
  upload(file: { buffer: Buffer } | undefined) {
    return summary(file?.buffer ?? new Uint8Array(0))
  }
}
Controller()(UploadController)
const descriptor = Object.getOwnPropertyDescriptor(UploadController.prototype, 'upload')
for (const decorator of [Post('upload'), UseInterceptors(FileInterceptor('file'))]) {
  decorator(UploadController.prototype, 'upload', descriptor as PropertyDescriptor)
}
UploadedFile()(UploadController.prototype, 'upload', 0)

class UploadModule {}
Module({
  imports: [IdempotencyModule.forRoot({ ...FW2_OPTIONS, store: new MemoryStore() })],
  controllers: [UploadController],
})(UploadModule)

const app = await NestFactory.create(UploadModule, { logger: false, rawBody: true })
await app.listen(Number(process.argv[2] ?? 0), '127.0.0.1')
ready(Number(new URL(await app.getUrl()).port))
