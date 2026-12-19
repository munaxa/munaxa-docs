import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';

import type { Library } from '@edms/contracts';
import { DomainError, ErrorCode } from '@edms/domain';

import { AccessPage } from '../../../../../../features/access/load-access';
import { adminGet } from '../../../../../../lib/admin/api';

/** Who can use a library — its top folder's access, in the library's words (19 Dec 2026). */
export default async function LibraryAccessPage({
  params,
}: {
  params: Promise<{ libraryId: string }>;
}): Promise<ReactNode> {
  const { libraryId } = await params;
  let library: Library;
  try {
    library = await adminGet<Library>(`/admin/libraries/${libraryId}`);
  } catch (error) {
    if (error instanceof DomainError && error.code === ErrorCode.NOT_FOUND) {
      notFound();
    }
    throw error;
  }
  return (
    <AccessPage
      folderId={library.rootFolderId}
      name={library.name}
      isLibrary
      backHref="/admin/libraries"
    />
  );
}
