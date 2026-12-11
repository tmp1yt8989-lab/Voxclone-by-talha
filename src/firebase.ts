import { initializeApp } from "firebase/app";
import { browserLocalPersistence, getAuth, GoogleAuthProvider, setPersistence } from "firebase/auth";
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  runTransaction,
  serverTimestamp,
} from "firebase/firestore";
import firebaseConfig from "../firebase-applet-config.json";

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => undefined);

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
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
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

void testConnection();

export async function syncVerifiedUserProfileToFirestore(params: {
  username: string;
  displayName: string;
  authProvider?: "google" | "gmail_password";
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email || !user.emailVerified) return;

  const cleanUsername = params.username.trim().slice(0, 24);
  if (!/^[a-zA-Z0-9_]{3,24}$/.test(cleanUsername)) return;
  const usernameLower = cleanUsername.toLowerCase();
  const cleanDisplayName = (params.displayName || cleanUsername).trim().slice(0, 64) || cleanUsername;
  const profilePath = `users/${user.uid}/private/profile`;
  const resolvedRole =
    user.email.toLowerCase() === "talhayt8989@gmail.com" && user.emailVerified ? "admin" : "user";

  try {
    const profileRef = doc(db, "users", user.uid, "private", "profile");
    const usernameRef = doc(db, "usernames", usernameLower);
    const existingProfileSnap = await getDoc(profileRef);

    await runTransaction(db, async (tx) => {
      const reservationSnap = await tx.get(usernameRef);
      if (!reservationSnap.exists()) {
        tx.set(usernameRef, {
          uid: user.uid,
          username: cleanUsername,
          createdAt: serverTimestamp(),
        });
      }

      if (!existingProfileSnap.exists()) {
        tx.set(profileRef, {
          uid: user.uid,
          email: user.email,
          username: cleanUsername,
          displayName: cleanDisplayName,
          authProvider: params.authProvider || "google",
          role: resolvedRole,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        tx.update(profileRef, {
          username: cleanUsername,
          displayName: cleanDisplayName,
          role: resolvedRole,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes("permission") || msg.includes("PERMISSION_DENIED")) {
      handleFirestoreError(error, OperationType.WRITE, profilePath);
    }
  }
}
