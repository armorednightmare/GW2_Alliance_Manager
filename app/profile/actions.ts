"use server";
import { db } from "@/lib/firebase-admin";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { AuthUser } from "@/lib/permissions";
import bcrypt from "bcryptjs";

export async function verifyAndLinkApiKey(apiKey: string) {
  const session = (await getServerSession(authOptions)) as { user: AuthUser } | null;
  if (!session?.user?.id) return { success: false, error: "Not logged in" };

  try {
    const res = await fetch(`https://api.guildwars2.com/v2/account?access_token=${apiKey}`);
    if (!res.ok) return { success: false, error: "Ungültiger API Key" };

    const data = await res.json();
    const accountName = data.name; // e.g. Name.1234

    // Find the member record
    const memberSnapshot = await db.collection("members").where("accountName", "==", accountName).limit(1).get();
    
    if (memberSnapshot.empty) {
      return { success: false, error: `Account ${accountName} existiert nicht in einer verknüpften Gilde. (Noch nicht gesynct?)` };
    }

    const member = memberSnapshot.docs[0];

    const userDoc = await db.collection("users").doc(session.user.id).get();
    
    let newRole = userDoc.data()?.role;
    if (newRole === "NEW_USER") {
      newRole = "WEB_MEMBER"; // Upgrade upon successful link
    }

    // Link it
    await db.collection("users").doc(session.user.id).update({
      memberId: member.id,
      role: newRole
    });

    return { success: true, accountName };
  } catch(e: any) {
    return { success: false, error: "Netzwerkfehler" };
  }
}

export async function unlinkAccount() {
  const session = (await getServerSession(authOptions)) as { user: AuthUser } | null;
  if (!session?.user?.id) return;

  await db.collection("users").doc(session.user.id).update({
    memberId: null
  });
}

export async function changePassword(currentUsername: string, currentPassword: string, newPassword: string) {
  const session = (await getServerSession(authOptions)) as { user: AuthUser } | null;
  if (!session?.user?.id) return { success: false, error: "Not logged in" };

  const userDoc = await db.collection("users").doc(session.user.id).get();
  const user = userDoc.data();
  
  if (!user || user.name !== currentUsername) {
    return { success: false, error: "Aktueller Benutzername ist falsch." };
  }

  // Verify current password (bcrypt-aware)
  const storedPassword = user.passwordHash;
  const isBcryptHash = typeof storedPassword === "string" && storedPassword.startsWith("$2");
  let passwordValid = false;

  if (isBcryptHash) {
    passwordValid = await bcrypt.compare(currentPassword, storedPassword);
  } else {
    passwordValid = (storedPassword === currentPassword);
  }

  if (!passwordValid) {
    return { success: false, error: "Aktuelles Passwort ist falsch." };
  }

  if (newPassword.length < 10) {
    return { success: false, error: "Das neue Passwort muss mindestens 10 Zeichen lang sein." };
  }

  const hash = await bcrypt.hash(newPassword, 10);
  await db.collection("users").doc(session.user.id).update({
    passwordHash: hash
  });

  return { success: true };
}

export async function deleteMyAccount() {
  const session = (await getServerSession(authOptions)) as { user: AuthUser } | null;
  if (!session?.user?.id) return { success: false, error: "Not logged in" };

  const userDoc = await db.collection("users").doc(session.user.id).get();
  const user = userDoc.data();
  if (user?.role === "ADMIN") {
    return { success: false, error: "Administratoren können sich nicht selbst löschen." };
  }

  await db.collection("users").doc(session.user.id).delete();

  return { success: true };
}
