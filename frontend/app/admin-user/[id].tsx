import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Application, Booking, Mission, User } from "@/src/api/client";
import { colors, radius, spacing } from "@/src/theme";
import { formatDate, formatDateTime } from "@/src/utils/format";

type Detail = User & {
  missions?: Mission[];
  bookings?: Booking[];
  applications?: Application[];
};

export default function AdminUserDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [user, setUser] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const u = await api<Detail>(`/admin/users/${id}`);
      setUser(u);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const showToast = (m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 2200);
  };

  const handleToggleActive = async () => {
    if (!user) return;
    try {
      await api(`/admin/users/${user.id}/active`, {
        method: "PATCH",
        body: { active: !user.active },
      });
      showToast(user.active ? "Compte désactivé" : "Compte réactivé");
      await load();
    } catch (e: any) {
      showToast(e.message || "Erreur");
    }
  };

  const handlePromote = async () => {
    if (!user) return;
    try {
      await api(`/admin/users/${user.id}/promote`, { method: "POST" });
      showToast("Promu administrateur");
      await load();
    } catch (e: any) {
      showToast(e.message || "Erreur");
    }
  };

  if (loading || !user) {
    return (
      <SafeAreaView style={styles.safe}>
        <ActivityIndicator color={colors.brandPrimary} style={{ marginTop: spacing.xxl }} />
      </SafeAreaView>
    );
  }

  const isCompany = user.role === "company";
  const isCandidate = user.role === "candidate";

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <View style={styles.headerBar}>
        <Pressable testID="back-button" onPress={() => router.back()} style={styles.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={colors.onSurface} />
        </Pressable>
        <Text style={styles.headerTitle}>Profil utilisateur</Text>
        <View style={{ width: 36 }} />
      </View>

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* Hero */}
        <View style={styles.hero}>
          <View
            style={[
              styles.avatar,
              isCompany && { backgroundColor: colors.brandPrimary },
              isCandidate && { backgroundColor: colors.success },
              user.role === "admin" && { backgroundColor: colors.error },
            ]}
          >
            <Ionicons
              name={isCompany ? "business" : user.role === "admin" ? "shield-checkmark" : "person"}
              size={32}
              color={colors.onBrandPrimary}
            />
          </View>
          <Text style={styles.name} testID="detail-name">
            {isCompany ? user.company_name || user.full_name : user.full_name || user.email}
          </Text>
          <Text style={styles.email}>{user.email}</Text>
          <View style={styles.roleBadge}>
            <Text style={styles.roleBadgeTxt}>
              {user.role === "candidate" ? "Candidat" : user.role === "company" ? "Entreprise" : "Admin"}
            </Text>
          </View>
          {!user.active && (
            <View style={styles.inactiveBadge}>
              <Text style={styles.inactiveTxt}>Compte désactivé</Text>
            </View>
          )}
        </View>

        {/* Actions */}
        <View style={styles.actions}>
          <Pressable
            testID="toggle-active-btn"
            style={[
              styles.actionBtn,
              user.active ? styles.warningBtn : styles.successBtn,
            ]}
            onPress={handleToggleActive}
          >
            <Ionicons
              name={user.active ? "ban-outline" : "checkmark-circle-outline"}
              size={18}
              color={colors.onBrandPrimary}
            />
            <Text style={styles.actionBtnTxt}>
              {user.active ? "Désactiver" : "Réactiver"}
            </Text>
          </Pressable>
          {user.role !== "admin" && (
            <Pressable
              testID="promote-btn"
              style={[styles.actionBtn, { backgroundColor: colors.surfaceTertiary, flex: 1 }]}
              onPress={handlePromote}
            >
              <Ionicons name="shield-checkmark-outline" size={18} color={colors.onSurface} />
              <Text style={[styles.actionBtnTxt, { color: colors.onSurface }]}>
                Promouvoir admin
              </Text>
            </Pressable>
          )}
        </View>

        {/* Infos */}
        <View style={styles.infoCard}>
          <InfoRow label="Inscrit le" value={formatDateTime(user.created_at)} />
          {user.city ? <InfoRow label="Ville" value={user.city} /> : null}
          {user.phone ? <InfoRow label="Téléphone" value={user.phone} /> : null}
          {user.bio ? <InfoRow label="À propos" value={user.bio} /> : null}
          {isCandidate && user.skills.length > 0 && (
            <View>
              <Text style={styles.infoLabel}>Compétences</Text>
              <View style={styles.chips}>
                {user.skills.map((s, i) => (
                  <View key={i} style={styles.chip}>
                    <Text style={styles.chipTxt}>{s}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>

        {/* Identity verification documents (candidates only) */}
        {isCandidate && user.documents_summary && (
          <AdminDocumentsSection
            userId={user.id}
            summary={user.documents_summary}
            onChanged={load}
            showToast={showToast}
          />
        )}

        {/* Company missions */}
        {isCompany && user.missions && user.missions.length > 0 && (
          <View>
            <Text style={styles.sectionTitle}>Missions publiées ({user.missions.length})</Text>
            {user.missions.map((m) => (
              <Pressable
                key={m.id}
                testID={`user-mission-${m.id}`}
                onPress={() => router.push(`/admin-mission/${m.id}`)}
                style={styles.itemCard}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle} numberOfLines={1}>{m.title}</Text>
                  <Text style={styles.itemMeta}>
                    {m.sector} · {m.location} · {formatDate(m.start_date)}
                  </Text>
                </View>
                <Text style={styles.itemRate}>{m.hourly_rate.toFixed(2)} €/h</Text>
              </Pressable>
            ))}
          </View>
        )}

        {/* Candidate applications */}
        {isCandidate && user.applications && user.applications.length > 0 && (
          <View>
            <Text style={styles.sectionTitle}>Candidatures ({user.applications.length})</Text>
            {user.applications.map((a) => (
              <View key={a.id} style={styles.itemCard} testID={`user-app-${a.id}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle} numberOfLines={1}>{a.mission_title}</Text>
                  <Text style={styles.itemMeta}>
                    {a.mission_location} · {formatDate(a.mission_start)}
                  </Text>
                </View>
                <Text style={styles.statusMini}>{a.status}</Text>
              </View>
            ))}
          </View>
        )}

        {/* Bookings */}
        {user.bookings && user.bookings.length > 0 && (
          <View>
            <Text style={styles.sectionTitle}>Réservations ({user.bookings.length})</Text>
            {user.bookings.map((b) => (
              <View key={b.id} style={styles.itemCard} testID={`user-booking-${b.id}`}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.itemTitle} numberOfLines={1}>{b.mission_title}</Text>
                  <Text style={styles.itemMeta}>
                    {b.location} · {formatDate(b.start_date)} → {formatDate(b.end_date)}
                  </Text>
                </View>
                <Text style={styles.itemRate}>{b.hourly_rate.toFixed(2)} €/h</Text>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      {toast && (
        <View style={styles.toast} testID="toast">
          <Text style={styles.toastTxt}>{toast}</Text>
        </View>
      )}
    </SafeAreaView>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

const DOC_KEYS = ["id_card", "vital_card", "address_proof", "rib", "cv"] as const;
const DOC_ICONS: Record<string, keyof typeof Ionicons.glyphMap> = {
  id_card: "card-outline",
  vital_card: "medkit-outline",
  address_proof: "home-outline",
  rib: "wallet-outline",
  cv: "document-text-outline",
};

function AdminDocumentsSection({
  userId,
  summary,
  onChanged,
  showToast,
}: {
  userId: string;
  summary: Record<string, any>;
  onChanged: () => void;
  showToast: (m: string) => void;
}) {
  const [busy, setBusy] = useState<string | null>(null);
  const [viewer, setViewer] = useState<any | null>(null);
  const [rejectFor, setRejectFor] = useState<string | null>(null);
  const [notes, setNotes] = useState("");

  const decide = async (key: string, status: "verified" | "rejected", note?: string) => {
    setBusy(key);
    try {
      await api(`/admin/users/${userId}/documents/${key}`, {
        method: "PATCH",
        body: { status, notes: note || null },
      });
      showToast(status === "verified" ? "Document validé" : "Document refusé");
      setRejectFor(null);
      setNotes("");
      onChanged();
    } catch (e: any) {
      showToast(e.message || "Erreur");
    } finally {
      setBusy(null);
    }
  };

  const openFile = async (key: string) => {
    try {
      const f = await api<any>(`/admin/users/${userId}/documents/${key}/file`);
      const mime = (f.mime_type || "").toLowerCase();
      // For PDFs on web: open in new tab
      if (Platform.OS === "web" && mime === "application/pdf") {
        try {
          const byteChars = atob(f.data);
          const bytes = new Uint8Array(byteChars.length);
          for (let i = 0; i < byteChars.length; i += 1) bytes[i] = byteChars.charCodeAt(i);
          const blob = new Blob([bytes], { type: "application/pdf" });
          const url = URL.createObjectURL(blob);
          window.open(url, "_blank");
          setTimeout(() => URL.revokeObjectURL(url), 60000);
          return;
        } catch {
          // fallback
        }
      }
      setViewer(f);
    } catch (e: any) {
      showToast(e.message || "Erreur");
    }
  };

  return (
    <View>
      <Text style={styles.sectionTitle}>Documents d'identité</Text>
      {DOC_KEYS.map((k) => {
        const d = summary[k] || { status: "missing", has_file: false, label: k };
        const isPending = d.status === "pending";
        const isVerified = d.status === "verified";
        const isRejected = d.status === "rejected";
        return (
          <View key={k} style={styles.itemCard} testID={`admin-doc-${k}`}>
            <Ionicons name={DOC_ICONS[k]} size={22} color={colors.brandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{d.label}</Text>
              <Text style={styles.itemMeta}>
                {isVerified
                  ? "✅ Vérifié"
                  : isPending
                  ? "🟡 En attente"
                  : isRejected
                  ? "❌ Refusé"
                  : "Non fourni"}
                {d.uploaded_at
                  ? `  ·  Téléversé ${new Date(d.uploaded_at).toLocaleDateString("fr-FR")}`
                  : ""}
              </Text>
              {isRejected && d.notes ? (
                <Text style={[styles.itemMeta, { color: colors.error }]}>
                  Motif : {d.notes}
                </Text>
              ) : null}
              {d.has_file && (
                <View style={{ flexDirection: "row", gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                  <Pressable
                    testID={`admin-view-${k}`}
                    onPress={() => openFile(k)}
                    style={[styles.miniBtn, { backgroundColor: colors.surfaceTertiary }]}
                  >
                    <Ionicons name="eye-outline" size={13} color={colors.onSurface} />
                    <Text style={styles.miniBtnTxt}>Voir</Text>
                  </Pressable>
                  {!isVerified && (
                    <Pressable
                      testID={`admin-verify-${k}`}
                      onPress={() => decide(k, "verified")}
                      disabled={busy === k}
                      style={[styles.miniBtn, { backgroundColor: "#DCFCE7" }]}
                    >
                      <Ionicons name="checkmark" size={13} color="#15803D" />
                      <Text style={[styles.miniBtnTxt, { color: "#15803D" }]}>Valider</Text>
                    </Pressable>
                  )}
                  {!isRejected && (
                    <Pressable
                      testID={`admin-reject-${k}`}
                      onPress={() => { setRejectFor(k); setNotes(""); }}
                      disabled={busy === k}
                      style={[styles.miniBtn, { backgroundColor: "#FEE2E2" }]}
                    >
                      <Ionicons name="close" size={13} color="#B91C1C" />
                      <Text style={[styles.miniBtnTxt, { color: "#B91C1C" }]}>Refuser</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </View>
          </View>
        );
      })}

      {/* Reject reason modal */}
      <Modal
        visible={!!rejectFor}
        transparent
        animationType="fade"
        onRequestClose={() => setRejectFor(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Motif de refus</Text>
            <TextInput
              value={notes}
              onChangeText={setNotes}
              placeholder="Ex : document illisible, expiré, …"
              placeholderTextColor={colors.muted}
              multiline
              style={styles.modalInput}
              testID="reject-notes-input"
              autoFocus
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Pressable
                style={[styles.miniBtn, { backgroundColor: colors.surfaceTertiary, flex: 1, justifyContent: "center" }]}
                onPress={() => setRejectFor(null)}
              >
                <Text style={styles.miniBtnTxt}>Annuler</Text>
              </Pressable>
              <Pressable
                testID="confirm-reject-btn"
                style={[styles.miniBtn, { backgroundColor: "#FEE2E2", flex: 1, justifyContent: "center" }]}
                onPress={() => rejectFor && decide(rejectFor, "rejected", notes.trim() || "Document non conforme")}
              >
                <Text style={[styles.miniBtnTxt, { color: "#B91C1C" }]}>Refuser</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* File viewer */}
      <Modal
        visible={!!viewer}
        transparent
        animationType="slide"
        onRequestClose={() => setViewer(null)}
      >
        <Pressable style={styles.modalBackdrop} onPress={() => setViewer(null)}>
          <Pressable style={styles.modalCard} onPress={() => {}}>
            <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: spacing.sm }}>
              <Text style={styles.modalTitle}>{viewer?.label}</Text>
              <Pressable onPress={() => setViewer(null)} testID="close-doc-viewer">
                <Ionicons name="close" size={22} color={colors.onSurface} />
              </Pressable>
            </View>
            {viewer && (viewer.mime_type || "").startsWith("image/") ? (
              <Image
                source={{ uri: `data:${viewer.mime_type};base64,${viewer.data}` }}
                style={{ width: "100%", height: 460, backgroundColor: "#000" }}
                resizeMode="contain"
              />
            ) : (
              <View style={{ padding: spacing.lg, alignItems: "center", gap: 8 }}>
                <Ionicons name="document-text" size={64} color={colors.brandPrimary} />
                <Text style={{ color: colors.muted }}>
                  Fichier {viewer?.mime_type || "?"} — téléchargez via API admin.
                </Text>
              </View>
            )}
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  headerBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSecondary,
  },
  iconBtn: { padding: spacing.xs },
  headerTitle: { fontSize: 16, fontWeight: "700", color: colors.onSurface },
  scroll: { padding: spacing.lg, paddingBottom: spacing.xxxl, gap: spacing.md },
  hero: { alignItems: "center", gap: 4, padding: spacing.lg },
  avatar: {
    width: 80,
    height: 80,
    borderRadius: 40,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.sm,
  },
  name: { color: colors.onSurface, fontSize: 20, fontWeight: "700" },
  email: { color: colors.muted, fontSize: 13 },
  roleBadge: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
    marginTop: spacing.xs,
  },
  roleBadgeTxt: { color: colors.onBrandSecondary, fontWeight: "700", fontSize: 11 },
  inactiveBadge: {
    backgroundColor: colors.error + "22",
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radius.pill,
    marginTop: spacing.xs,
  },
  inactiveTxt: { color: colors.error, fontWeight: "700", fontSize: 11 },
  actions: { flexDirection: "row", gap: spacing.sm },
  actionBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.xs,
    paddingVertical: 12,
    borderRadius: radius.md,
    flex: 1,
  },
  warningBtn: { backgroundColor: colors.error },
  successBtn: { backgroundColor: colors.success },
  actionBtnTxt: { color: colors.onBrandPrimary, fontWeight: "700", fontSize: 13 },
  infoCard: {
    backgroundColor: colors.surfaceSecondary,
    borderRadius: radius.lg,
    padding: spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: spacing.sm,
  },
  infoRow: { gap: 2 },
  infoLabel: { color: colors.muted, fontSize: 12 },
  infoValue: { color: colors.onSurface, fontSize: 14, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6 },
  chip: {
    backgroundColor: colors.brandSecondary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  chipTxt: { color: colors.onBrandSecondary, fontSize: 12, fontWeight: "600" },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: colors.onSurface, marginTop: spacing.sm },
  itemCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surfaceSecondary,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    marginBottom: spacing.xs,
  },
  itemTitle: { color: colors.onSurface, fontWeight: "700", fontSize: 13 },
  itemMeta: { color: colors.muted, fontSize: 11, marginTop: 2 },
  itemRate: { color: colors.brandPrimary, fontWeight: "800", fontSize: 13 },
  statusMini: {
    color: colors.onSurfaceTertiary,
    fontSize: 11,
    fontWeight: "700",
    backgroundColor: colors.surfaceTertiary,
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  toast: {
    position: "absolute",
    bottom: 24,
    left: spacing.lg,
    right: spacing.lg,
    backgroundColor: colors.surfaceInverse,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: "center",
  },
  toastTxt: { color: colors.onSurfaceInverse, fontWeight: "600" },
  miniBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  miniBtnTxt: { fontSize: 11, fontWeight: "700", color: colors.onSurface },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    alignItems: "center",
    padding: spacing.lg,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    width: "100%",
    maxWidth: 480,
    padding: spacing.md,
    gap: spacing.sm,
  },
  modalTitle: { fontWeight: "800", fontSize: 16, color: colors.onSurface },
  modalInput: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.sm,
    minHeight: 80,
    color: colors.onSurface,
    textAlignVertical: "top",
  },
});
