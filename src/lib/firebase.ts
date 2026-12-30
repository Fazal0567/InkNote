import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  NotebookPage,
  NotebookWithPages,
  PageElement,
} from '../types/notebook';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
];
for (const scope of WORKSPACE_SCOPES) {
  googleProvider.addScope(scope);
}
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Keep Google Drive OAuth access token strictly in memory (never localStorage/sessionStorage)
let cachedDriveAccessToken: string | null = null;
let isSigningIn = false;

export function getDriveAccessToken(): string | null {
  return cachedDriveAccessToken;
}

export function clearDriveAccessToken(): void {
  cachedDriveAccessToken = null;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionTested = false;
export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (nextUser) => {
    if (!nextUser && !isSigningIn) {
      cachedDriveAccessToken = null;
    }
    callback(nextUser);
  });
}

export async function signInWithGoogle(): Promise<User> {
  isSigningIn = true;
  try {
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, googleProvider);
    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    if (oauthCred?.accessToken) {
      cachedDriveAccessToken = oauthCred.accessToken;
    }
    return cred.user;
  } finally {
    isSigningIn = false;
  }
}

export async function reconnectGoogleDrive(emailHint?: string | null): Promise<string | null> {
  if (cachedDriveAccessToken) return cachedDriveAccessToken;
  isSigningIn = true;
  try {
    const provider = new GoogleAuthProvider();
    for (const scope of WORKSPACE_SCOPES) {
      provider.addScope(scope);
    }
    const hint = emailHint ?? auth.currentUser?.email ?? undefined;
    provider.setCustomParameters(
      hint ? { login_hint: hint } : {}
    );
    const cred = await signInWithPopup(auth, provider);
    const oauthCred = GoogleAuthProvider.credentialFromResult(cred);
    if (oauthCred?.accessToken) {
      cachedDriveAccessToken = oauthCred.accessToken;
      return cachedDriveAccessToken;
    }
    return null;
  } finally {
    isSigningIn = false;
  }
}

export async function signOutUser(): Promise<void> {
  await signOut(auth);
  cachedDriveAccessToken = null;
}

function sanitizeId(id: string): string {
  const clean = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return clean || 'item';
}

function chunkElements(elements: PageElement[]): PageElement[][] {
  const chunks: PageElement[][] = [];
  let current: PageElement[] = [];
  let currentBytes = 0;
  const maxBytes = 550 * 1024;
  const maxItems = 200;

  for (const el of elements) {
    // Strip undefined optional fields so Firestore accepts native maps cleanly
    const cleanEl = Object.fromEntries(
      Object.entries(el).filter(([, v]) => v !== undefined)
    ) as unknown as PageElement;
    const size = JSON.stringify(cleanEl).length;
    if (
      current.length > 0 &&
      (current.length >= maxItems || currentBytes + size > maxBytes)
    ) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(cleanEl);
    currentBytes += size;
  }

  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

export async function backupNotebooksToCloud(
  notebooks: NotebookWithPages[],
  onProgress?: (label: string) => void
): Promise<{ notebookCount: number; pageCount: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google to back up your notebooks.');

  let pageCount = 0;

  for (let ni = 0; ni < notebooks.length; ni++) {
    const nb = notebooks[ni];
    const nbId = sanitizeId(nb.id);
    const nbPath = `users/${uid}/notebooks/${nbId}`;
    onProgress?.(`Backing up "${nb.title}" (${ni + 1}/${notebooks.length})...`);

    const orderedPageIds = nb.pages.slice(0, 200).map((p) => sanitizeId(p.id));
    const nbRef = doc(db, nbPath);

    let existingCreatedAt: Timestamp | null = null;
    try {
      const snap = await getDoc(nbRef);
      if (snap.exists() && snap.data().createdAt instanceof Timestamp) {
        existingCreatedAt = snap.data().createdAt as Timestamp;
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, nbPath);
    }

    try {
      await setDoc(nbRef, {
        ownerId: uid,
        title: (nb.title || 'Untitled').slice(0, 120),
        coverColor: (nb.coverColor || '#1E3A8A').slice(0, 20),
        coverAccent: (nb.coverAccent || '#93C5FD').slice(0, 20),
        defaultPaperStyle: nb.defaultPaperStyle,
        defaultPaperColor: (nb.defaultPaperColor || '#FFFFFF').slice(0, 20),
        defaultCanvasMode: nb.defaultCanvasMode,
        isFavorite: Boolean(nb.isFavorite),
        pageOrder: orderedPageIds,
        pageCount: orderedPageIds.length,
        createdAt: existingCreatedAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, nbPath);
    }

    const pages = nb.pages.slice(0, 200);
    for (const page of pages) {
      pageCount++;
      const pgId = sanitizeId(page.id);
      const pgPath = `${nbPath}/pages/${pgId}`;
      const pgRef = doc(db, pgPath);
      const chunks = chunkElements(page.elements);

      let pgCreatedAt: Timestamp | null = null;
      try {
        const snap = await getDoc(pgRef);
        if (snap.exists() && snap.data().createdAt instanceof Timestamp) {
          pgCreatedAt = snap.data().createdAt as Timestamp;
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, pgPath);
      }

      try {
        await setDoc(pgRef, {
          ownerId: uid,
          notebookId: nbId,
          title: (page.title || 'Untitled Page').slice(0, 120),
          paperStyle: page.paperStyle,
          paperColor: (page.paperColor || '#FFFFFF').slice(0, 20),
          canvasMode: page.canvasMode,
          width: Math.max(200, Math.min(4000, Math.round(page.width))),
          height: Math.max(200, Math.min(4000, Math.round(page.height))),
          chunkCount: chunks.length,
          createdAt: pgCreatedAt ?? serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, pgPath);
      }

      // Remove stale extra chunks if page shrank
      const chunksColPath = `${pgPath}/chunks`;
      try {
        const existingChunksSnap = await getDocs(
          query(
            collection(db, chunksColPath),
            where('ownerId', '==', uid),
            limit(100)
          )
        );
        for (const chunkDoc of existingChunksSnap.docs) {
          const idx = chunkDoc.data().chunkIndex;
          if (typeof idx === 'number' && idx >= chunks.length) {
            await deleteDoc(doc(db, chunksColPath, chunkDoc.id));
          }
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, chunksColPath);
      }

      for (let ci = 0; ci < chunks.length; ci++) {
        const chunkId = `chunk_${ci}`;
        const chunkPath = `${chunksColPath}/${chunkId}`;
        try {
          await setDoc(doc(db, chunkPath), {
            ownerId: uid,
            notebookId: nbId,
            pageId: pgId,
            chunkIndex: ci,
            elements: chunks[ci],
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.WRITE, chunkPath);
        }
      }
    }
  }

  return { notebookCount: notebooks.length, pageCount };
}

export async function restoreNotebooksFromCloud(
  onProgress?: (label: string) => void
): Promise<NotebookWithPages[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in with Google to restore your notebooks.');

  const nbsColPath = `users/${uid}/notebooks`;
  let nbSnap;
  try {
    nbSnap = await getDocs(
      query(collection(db, nbsColPath), where('ownerId', '==', uid), limit(200))
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, nbsColPath);
  }

  const restored: NotebookWithPages[] = [];

  for (let i = 0; i < nbSnap.docs.length; i++) {
    const nbDoc = nbSnap.docs[i];
    const data = nbDoc.data();
    onProgress?.(`Restoring "${String(data.title || 'Notebook')}" (${i + 1}/${nbSnap.docs.length})...`);

    const pagesColPath = `${nbsColPath}/${nbDoc.id}/pages`;
    let pagesSnap;
    try {
      pagesSnap = await getDocs(
        query(collection(db, pagesColPath), where('ownerId', '==', uid), limit(200))
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, pagesColPath);
    }

    const pageMap = new Map<string, NotebookPage>();
    for (const pgDoc of pagesSnap.docs) {
      const pData = pgDoc.data();
      const chunksColPath = `${pagesColPath}/${pgDoc.id}/chunks`;
      let chunksSnap;
      try {
        chunksSnap = await getDocs(queryOrCollection(chunksColPath, uid));
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, chunksColPath);
      }

      const sortedChunks = chunksSnap.docs
        .map((d) => d.data())
        .sort((a, b) => Number(a.chunkIndex ?? 0) - Number(b.chunkIndex ?? 0));

      const elements: PageElement[] = [];
      for (const ch of sortedChunks) {
        if (Array.isArray(ch.elements)) {
          elements.push(...(ch.elements as PageElement[]));
        }
      }

      const createdAt =
        pData.createdAt instanceof Timestamp ? pData.createdAt.toMillis() : Date.now();
      const updatedAt =
        pData.updatedAt instanceof Timestamp ? pData.updatedAt.toMillis() : Date.now();

      pageMap.set(pgDoc.id, {
        id: pgDoc.id,
        notebookId: nbDoc.id,
        title: String(pData.title || 'Untitled Page'),
        paperStyle: pData.paperStyle || 'ruled',
        paperColor: String(pData.paperColor || '#FFFFFF'),
        canvasMode: pData.canvasMode || 'paged',
        width: Number(pData.width || 794),
        height: Number(pData.height || 1123),
        elements,
        createdAt,
        updatedAt,
      });
    }

    const pageOrder: string[] = Array.isArray(data.pageOrder)
      ? data.pageOrder.filter((x): x is string => typeof x === 'string')
      : [];
    const orderedPages: NotebookPage[] = [];
    for (const pid of pageOrder) {
      const found = pageMap.get(pid);
      if (found) {
        orderedPages.push(found);
        pageMap.delete(pid);
      }
    }
    for (const leftover of pageMap.values()) {
      orderedPages.push(leftover);
    }

    const createdAt =
      data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
    const updatedAt =
      data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : Date.now();

    restored.push({
      id: nbDoc.id,
      title: String(data.title || 'Untitled Notebook'),
      coverColor: String(data.coverColor || '#1E3A8A'),
      coverAccent: String(data.coverAccent || '#93C5FD'),
      defaultPaperStyle: data.defaultPaperStyle || 'ruled',
      defaultPaperColor: String(data.defaultPaperColor || '#FFFFFF'),
      defaultCanvasMode: data.defaultCanvasMode || 'paged',
      isFavorite: Boolean(data.isFavorite),
      pageOrder: orderedPages.map((p) => p.id),
      createdAt,
      updatedAt,
      pages: orderedPages,
    });
  }

  return restored.sort((a, b) => b.updatedAt - a.updatedAt);
}

function queryOrCollection(path: string, uid: string) {
  return query(collection(db, path), where('ownerId', '==', uid), limit(100));
}

export async function getCloudNotebookCount(): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) return 0;
  const nbsColPath = `users/${uid}/notebooks`;
  try {
    const snap = await getDocs(
      query(collection(db, nbsColPath), where('ownerId', '==', uid), limit(200))
    );
    return snap.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, nbsColPath);
  }
}
