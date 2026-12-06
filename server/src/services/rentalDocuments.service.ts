import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.js';
import { documents } from '../db/schema.js';
import { validateDocumentUpload } from './documentUpload.service.js';
import { type RentalAttachment } from '../shared/contracts.js';

/** Append uploaded documents without deleting contract history; retries reuse existing files. */
export async function storeRentalAttachments(customerId: string, rentalId: string, attachments: RentalAttachment[], executor: Pick<typeof db, 'select' | 'insert'> = db) {
  for (const attachment of attachments) {
    const [existing] = await executor.select({ id: documents.id }).from(documents).where(and(
      eq(documents.rentalId, rentalId), eq(documents.fileName, attachment.fileName), eq(documents.fileUrl, attachment.fileUrl),
    )).limit(1);
    if (!existing) {
      const { mimeType, fileSizeBytes } = validateDocumentUpload(attachment);
      await executor.insert(documents).values({ ...attachment, customerId, rentalId, mimeType, fileSizeBytes });
    }
  }
  return executor.select().from(documents).where(eq(documents.rentalId, rentalId));
}
