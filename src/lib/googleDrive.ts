export interface DriveBackupFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
  webViewLink?: string;
}

const DRIVE_FOLDER_NAME = 'InkNote Backups';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

export class DriveAuthError extends Error {
  constructor(message = 'Google Drive session expired. Please reconnect Google Drive.') {
    super(message);
    this.name = 'DriveAuthError';
  }
}

async function handleDriveResponse(res: Response, fallback: string): Promise<Response> {
  if (res.status === 401) {
    throw new DriveAuthError();
  }
  if (!res.ok) {
    let detail = fallback;
    try {
      const json = (await res.json()) as { error?: { message?: string } };
      if (json?.error?.message) detail = json.error.message;
    } catch {
      // ignore json parse failure
    }
    throw new Error(detail);
  }
  return res;
}

function escapeDriveQuery(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findOrCreateInkNoteFolder(
  accessToken: string
): Promise<string> {
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQuery(
    DRIVE_FOLDER_NAME
  )}' and trashed = false`;
  const searchRes = await fetch(
    `${DRIVE_FILES_API}?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  await handleDriveResponse(searchRes, 'Could not search Google Drive folders.');
  const searchData = (await searchRes.json()) as {
    files?: { id: string; name: string }[];
  };
  if (searchData.files && searchData.files.length > 0) {
    return searchData.files[0].id;
  }

  const createRes = await fetch(`${DRIVE_FILES_API}?fields=id,name`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: DRIVE_FOLDER_NAME,
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  await handleDriveResponse(createRes, 'Could not create InkNote Backups folder in Google Drive.');
  const created = (await createRes.json()) as { id: string };
  return created.id;
}

export async function listDrivePdfBackups(
  accessToken: string
): Promise<{ folderId: string | null; files: DriveBackupFile[] }> {
  const folderQ = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeDriveQuery(
    DRIVE_FOLDER_NAME
  )}' and trashed = false`;
  const folderRes = await fetch(
    `${DRIVE_FILES_API}?q=${encodeURIComponent(folderQ)}&fields=files(id,name)&pageSize=5`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  await handleDriveResponse(folderRes, 'Could not read Google Drive folder.');
  const folderData = (await folderRes.json()) as { files?: { id: string }[] };
  const folderId = folderData.files?.[0]?.id ?? null;
  if (!folderId) return { folderId: null, files: [] };

  const filesQ = `'${escapeDriveQuery(
    folderId
  )}' in parents and mimeType = 'application/pdf' and trashed = false`;
  const filesRes = await fetch(
    `${DRIVE_FILES_API}?q=${encodeURIComponent(
      filesQ
    )}&fields=files(id,name,modifiedTime,size,webViewLink)&orderBy=modifiedTime desc&pageSize=100`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  await handleDriveResponse(filesRes, 'Could not list PDF backups in Google Drive.');
  const filesData = (await filesRes.json()) as { files?: DriveBackupFile[] };
  return { folderId, files: filesData.files ?? [] };
}

export async function uploadPdfMultipart(
  accessToken: string,
  fileName: string,
  pdfBlob: Blob,
  folderId: string,
  existingFileId?: string
): Promise<DriveBackupFile> {
  const boundary = `inknote_${Date.now().toString(36)}`;
  const metadata = existingFileId
    ? { name: fileName, mimeType: 'application/pdf' }
    : { name: fileName, mimeType: 'application/pdf', parents: [folderId] };

  const metaPart = JSON.stringify(metadata);
  const body = new Blob(
    [
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n`,
      `--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,
      pdfBlob,
      `\r\n--${boundary}--`,
    ],
    { type: `multipart/related; boundary=${boundary}` }
  );

  const url = existingFileId
    ? `${DRIVE_UPLOAD_API}/${existingFileId}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`
    : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,modifiedTime,size,webViewLink`;

  const res = await fetch(url, {
    method: existingFileId ? 'PATCH' : 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  await handleDriveResponse(res, `Failed to upload "${fileName}" to Google Drive.`);
  return (await res.json()) as DriveBackupFile;
}

export async function deleteDrivePdfFile(
  accessToken: string,
  fileId: string
): Promise<void> {
  const res = await fetch(`${DRIVE_FILES_API}/${fileId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 204) return;
  await handleDriveResponse(res, 'Could not delete PDF backup from Google Drive.');
}
