import type { ReactNode } from 'react';

import { AccessPage, folderOrNotFound } from '../../../../../../../../features/access/load-access';

/** Who can use one folder (19 Dec 2026). */
export default async function FolderAccessPage({
  params,
}: {
  params: Promise<{ libraryId: string; folderId: string }>;
}): Promise<ReactNode> {
  const { libraryId, folderId } = await params;
  const folder = await folderOrNotFound(folderId);
  return (
    <AccessPage
      folderId={folder.id}
      name={folder.name}
      isLibrary={folder.isRoot}
      backHref={`/admin/libraries/${libraryId}/folders`}
    />
  );
}
